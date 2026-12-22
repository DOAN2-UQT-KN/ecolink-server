/**
 * Admin verification invitations for an area (specs/028 US3), against a real Postgres + PostGIS.
 * Identity is a local stand-in that holds the residents. `areas` is never truncated.
 */
process.env.JWT_SECRET = process.env.JWT_SECRET || "it-jwt-secret";
// TEMP-ADMIN-OPEN: remove before release. A local .env may open the admin check; the 403 cases need it closed.
process.env.ADMIN_CHECK_OFF = "false";

import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { inspect } from "node:util";
import express from "express";
import jwt from "jsonwebtoken";
import { prisma, withFailingOutbox } from "./setup/test-db";
import areaRoutes from "../modules/area/area.routes";
import { riskSiteService } from "../modules/risk_site/risk-site.service";
import { resetHttpCircuitsForTests } from "../resilience/http-circuit";
import { errorHandler } from "../middleware/error.middleware";
import { camelCaseRequestBody, snakeCaseResponseBody } from "../middleware/case-transform.middleware";

const DAY = 24 * 60 * 60 * 1000;
const RUN = `it3-${randomUUID().slice(0, 8)}`;
const NEXT_RUN = `${RUN}-next`;
const ADMIN = randomUUID();
const COORDINATE = /\b(1[01]|10[67])\.\d{4,}/;

type Point = { lat: number; lng: number };
type Area = Point & { id: number; name: string };

/** `area` is invited in most cases; `neighbour` touches it, so they share the residents around. */
let area: Area;
let neighbour: Area;
/** 4.9 km and 5.1 km east of the easternmost point of `area`. */
let justInside: Point;
let justOutside: Point;

/* ----------------------------------------------------------------------------- identity stand-in */

/** Residents with a saved location. */
let saved: { id: string; at: Point }[];
let optedOut: Set<string>;
/** Deleted or non-active accounts: left out by the filter only with `activeOnly`. */
let closed: Set<string>;
/** Every resident id made so far: none may appear in a response or a log line. */
const residentIds = new Set<string>();

type Call = "polygons" | "filter";
/** Replaces the answer of one lookup call; `n` counts calls of that kind from 1. */
let fault: ((call: Call, n: number) => { status: number; body: object } | undefined) | null;
let polygonCalls: [number, number][][][];
let filterCalls: { kind: string; userIds: string[]; activeOnly?: boolean }[];
let filtersInFlight: number;
let filtersOverlapped: boolean;
/** Answer with `userIds` in place of `user_ids`; the caller accepts both. */
let camelAnswers: boolean;

const resident = (): string => {
  const id = randomUUID();
  residentIds.add(id);
  return id;
};

function inRing({ lat, lng }: Point, ring: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const answer = (ids: string[]) => ({ success: true, data: camelAnswers ? { userIds: ids } : { user_ids: ids } });

const identity = express()
  .use(express.json()) // the same 100 KB limit as identity-service
  .use((req, res, next) => {
    if (req.header("x-internal-api-key") !== "it-identity-key") return void res.status(401).json({ success: false });
    next();
  })
  .post("/internal/v1/users/by-ids", (req, res) => {
    const users = (req.body.ids as string[])
      .filter((id) => id === ADMIN)
      .map((id) => ({ id, name: "Admin An", email: "an@x.dev" }));
    res.json({ success: true, data: { users } });
  })
  .post("/internal/v1/users/ids-in-polygons", (req, res) => {
    polygonCalls.push(req.body.polygons);
    const broken = fault?.("polygons", polygonCalls.length);
    if (broken) return void res.status(broken.status).json(broken.body);
    const rings = req.body.polygons as [number, number][][];
    res.json(answer(saved.filter((r) => rings.some((ring) => inRing(r.at, ring))).map((r) => r.id)));
  })
  .post("/internal/v1/users/notification-prefs/filter", async (req, res) => {
    filterCalls.push(req.body);
    const n = filterCalls.length;
    filtersOverlapped ||= filtersInFlight > 0;
    filtersInFlight++;
    await new Promise((r) => setTimeout(r, 10));
    filtersInFlight--;
    const broken = fault?.("filter", n);
    if (broken) return void res.status(broken.status).json(broken.body);
    const { userIds, activeOnly } = req.body as { userIds: string[]; activeOnly?: boolean };
    if (userIds.length > 500) return void res.status(400).json({ success: false });
    res.json(answer(userIds.filter((id) => !optedOut.has(id) && !(activeOnly && closed.has(id)))));
  });

/* ----------------------------------------------------------------------------------------- calls */

const app = express()
  .use(express.json(), camelCaseRequestBody, snakeCaseResponseBody)
  .use("/api/v1/admin/areas", areaRoutes)
  .use(errorHandler);

let server: ReturnType<typeof app.listen>;
let identityServer: ReturnType<typeof identity.listen>;
let identityUrl: string;
let base: string;
let responses: string[];
let logged: string[];

const token = (userId: string, role = "admin") =>
  jwt.sign({ userId, email: "it@x.dev", role }, process.env.JWT_SECRET!);

async function call(method: "GET" | "POST", url: string, userId: string = ADMIN) {
  const res = await fetch(base + url, { method, headers: { authorization: `Bearer ${token(userId)}` } });
  const text = await res.text();
  responses.push(text);
  return { status: res.status, body: (text.startsWith("{") ? JSON.parse(text) : text) as any };
}

const send = (to: Area = area, userId?: string) => call("POST", `/${to.id}/verification-invitations`, userId);

async function view(of: Area = area): Promise<any> {
  const res = await call("GET", `/${of.id}/verification`);
  expect(res.status).toBe(200);
  return res.body.data;
}

/* -------------------------------------------------------------------------------------- fixtures */

/**
 * The High spots of `area`, a few metres apart, `linked` nearest to the area's own point. All are
 * open until `settle()`.
 */
const SPOTS = ["linked", "yes", "none", "disputed", "weakNo", "open1", "open2"] as const;
type Spot = (typeof SPOTS)[number];
const key = (spot: Spot) => `it:a:${spot}`;
const ALL_KEYS = SPOTS.map(key).sort();
/** What an invitation includes after `settle()`. */
const OPEN_KEYS = [key("weakNo"), key("open1"), key("open2")].sort();

async function cell(version: string, cellKey: string, of: Area, offset: number, risk: number) {
  await prisma.riskCell.create({
    data: { version, cellKey, centerLat: of.lat, centerLng: of.lng + offset * 0.0001, risk, areaId: of.id },
  });
}

/** 9 High cells (7 in `area`, 2 in `neighbour`) and 20 low ones far away, out of any prompt radius. */
async function seedRun(version: string) {
  await prisma.riskModelRun.create({ data: { version, gridSizeM: 250, cellCount: 29 } });
  for (const [i, spot] of SPOTS.entries()) await cell(version, key(spot), area, i, 0.9);
  for (const i of [0, 1]) await cell(version, `it:b:${i}`, neighbour, i, 0.9);
  const hanoi = { ...area, lat: 21.0285, lng: 105.8542 };
  for (let i = 0; i < 20; i++) await cell(version, `it:low:${i}`, hanoi, i, 0.1);
}

async function activate(version: string | null) {
  await prisma.riskModelRun.updateMany({ data: { isActive: false } });
  if (version) await prisma.riskModelRun.update({ where: { version }, data: { isActive: true } });
}

const vote = (spot: Spot, verdict: "yes" | "no") =>
  prisma.riskSiteVote.create({
    data: {
      cellKey: key(spot),
      modelVersion: RUN,
      latitude: area.lat,
      longitude: area.lng,
      userId: randomUUID(),
      verdict,
      distanceM: 50,
    },
  });

async function report(userId: string | null, at: Point, extra: object = {}) {
  return prisma.report.create({
    data: { title: "r", userId, latitude: at.lat, longitude: at.lng, status: 12, ...extra },
  });
}

/** linked: a report from the forecast. yes, none, disputed: a verdict. weakNo: one "no", still open. */
async function settle() {
  const r = await report(null, area);
  await prisma.riskCellReport.create({ data: { reportId: r.id, version: RUN, cellKey: key("linked"), userId: randomUUID() } });
  await vote("yes", "yes");
  await vote("none", "no");
  await vote("none", "no");
  await vote("disputed", "yes");
  await vote("disputed", "no");
  await vote("disputed", "no");
  await vote("weakNo", "no");
}

const savedAt = (at: Point, count = 1) =>
  Array.from({ length: count }, () => {
    const id = resident();
    saved.push({ id, at });
    return id;
  });

const notice = (userId: string, age: number) =>
  prisma.residentVerifyNotice.create({ data: { userId, notifiedAt: new Date(Date.now() - age) } });

/** Makes every invitation and notice `ms` older. */
async function age(ms: number) {
  await prisma.$executeRaw`UPDATE area_verification_invitations SET created_at = created_at - ${ms}::float8 * interval '1 millisecond'`;
  await prisma.$executeRaw`UPDATE resident_verify_notices SET notified_at = notified_at - ${ms}::float8 * interval '1 millisecond'`;
}

const events = () =>
  prisma.outboxEvent.findMany({ where: { aggregateType: "area_verification_invitation" } });
const recipients = async () =>
  (await events()).flatMap((e) => (e.payload as { userIds: string[] }).userIds).sort();

async function expectNothingRecorded() {
  expect(await prisma.areaVerificationInvitation.count()).toBe(0);
  expect(await prisma.residentVerifyNotice.count()).toBe(0);
  expect(await prisma.outboxEvent.count()).toBe(0);
}

/** Holds the lock `lock` takes until both sends are waiting on a lock, so they really overlap. */
async function atOnce(lock: (tx: any) => Promise<unknown>, sends: () => ReturnType<typeof send>[]) {
  let results!: Promise<Awaited<ReturnType<typeof send>>[]>;
  let blocked = 0;
  await prisma.$transaction(
    async (tx) => {
      await lock(tx);
      results = Promise.all(sends());
      for (let i = 0; i < 100 && blocked < 2; i++) {
        await new Promise((r) => setTimeout(r, 100));
        const [row] = await prisma.$queryRaw<{ n: number }[]>`
          SELECT count(*)::int AS n FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock'`;
        blocked = row.n;
      }
    },
    { timeout: 30_000 },
  );
  const out = await results;
  expect(blocked).toBe(2);
  return out;
}

/* ----------------------------------------------------------------------------------------- hooks */

async function clear() {
  // RESTRICT foreign keys: invitations go before the runs they point to.
  await prisma.areaVerificationInvitation.deleteMany();
  await prisma.residentVerifyNotice.deleteMany();
  await prisma.outboxEvent.deleteMany();
  await prisma.riskSiteVote.deleteMany();
  await prisma.riskCellReport.deleteMany();
  await prisma.report.deleteMany();
}

beforeAll(async () => {
  server = app.listen(0);
  identityServer = identity.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/admin/areas`;
  identityUrl = `http://127.0.0.1:${(identityServer.address() as AddressInfo).port}`;

  await prisma.$executeRawUnsafe(
    `TRUNCATE outbox_events, reports, campaigns, organizations, risk_model_runs RESTART IDENTITY CASCADE`,
  );
  [area] = await prisma.$queryRaw<Area[]>`
    SELECT id, name, ST_Y(ST_PointOnSurface(geom)) AS lat, ST_X(ST_PointOnSurface(geom)) AS lng
    FROM areas WHERE id = area_id_at(10.7769, 106.7009)`;
  [neighbour] = await prisma.$queryRaw<Area[]>`
    SELECT b.id, b.name, ST_Y(ST_PointOnSurface(b.geom)) AS lat, ST_X(ST_PointOnSurface(b.geom)) AS lng
    FROM areas a JOIN areas b ON b.id <> a.id AND ST_Intersects(a.geom, b.geom)
    WHERE a.id = ${area.id} ORDER BY b.id LIMIT 1`;
  const east = async (metres: number) => {
    const [p] = await prisma.$queryRaw<Point[]>`
      SELECT ST_Y(q) AS lat, ST_X(q) AS lng FROM (
        SELECT ST_Project(d.geom::geography, ${metres}::float8, radians(90))::geometry AS q
        FROM areas a CROSS JOIN LATERAL ST_DumpPoints(a.geom) d
        WHERE a.id = ${area.id} ORDER BY ST_X(d.geom) DESC LIMIT 1) s`;
    return p;
  };
  justInside = await east(4900);
  justOutside = await east(5100);
  await clear();
  await seedRun(RUN);
});

beforeEach(async () => {
  await clear();
  await prisma.riskModelRun.deleteMany({ where: { version: NEXT_RUN } });
  await activate(RUN);
  resetHttpCircuitsForTests();
  process.env.IDENTITY_SERVICE_URL = identityUrl;
  process.env.INTERNAL_IDENTITY_API_KEY = "it-identity-key";
  saved = [];
  optedOut = new Set();
  closed = new Set();
  fault = null;
  polygonCalls = [];
  filterCalls = [];
  filtersInFlight = 0;
  filtersOverlapped = false;
  camelAnswers = false;
  responses = [];
  logged = [];
  const capture = (...args: unknown[]) => {
    logged.push(args.map((a) => (typeof a === "string" ? a : inspect(a, { depth: 8, maxArrayLength: null }))).join(" "));
    return true;
  };
  for (const level of ["log", "info", "warn", "error", "debug"] as const) jest.spyOn(console, level).mockImplementation(capture);
  for (const stream of [process.stdout, process.stderr]) jest.spyOn(stream, "write").mockImplementation(capture);
});

/** Holds for every case, failures included: no resident, position or cell leaves through a response or a log. */
afterEach(() => {
  jest.restoreAllMocks();
  const output = [...responses, ...logged].join("\n");
  expect([...residentIds].filter((id) => output.includes(id))).toEqual([]);
  expect(output).not.toMatch(COORDINATE);
  expect(responses.join("\n")).not.toContain("it:a:");
});

afterAll(async () => {
  server?.close();
  identityServer?.close();
  await clear();
  await prisma.riskModelRun.deleteMany({ where: { version: { in: [RUN, NEXT_RUN] } } });
  await prisma.$disconnect();
});

/* ----------------------------------------------------------------------------------------- cases */

describe("guard", () => {
  it("answers 401 without a token and 403 to a non-admin on both routes", async () => {
    for (const [method, path] of [
      ["GET", "verification"],
      ["POST", "verification-invitations"],
    ]) {
      const url = `${base}/${area.id}/${path}`;
      expect((await fetch(url, { method })).status).toBe(401);
      const res = await fetch(url, { method, headers: { authorization: `Bearer ${token(ADMIN, "user")}` } });
      expect(res.status).toBe(403);
      expect(await res.json()).not.toHaveProperty("data");
    }
    await expectNothingRecorded();
  });

  it("answers 404 for an unknown area on both routes", async () => {
    const unknown = { ...area, id: 999999999 };
    for (const res of [await call("GET", `/${unknown.id}/verification`), await send(unknown)]) {
      expect(res.status).toBe(404);
      expect(res.body).toMatchObject({ code: "NOT_FOUND" });
    }
  });
});

describe("GET /:areaId/verification", () => {
  it("counts every High spot once: a report without a verdict counts as with trash", async () => {
    await settle();
    expect(await view()).toEqual({
      forecast_version: RUN,
      high_spot_count: 7,
      has_trash_count: 2,
      no_trash_count: 1,
      disputed_count: 1,
      unanswered_count: 3,
      blocked_reason: null,
      next_allowed_at: null,
      last_invitation: null,
    });
  });
});

describe("POST /:areaId/verification-invitations", () => {
  it("includes the open spots only, and counts notified and skipped residents", async () => {
    await settle();
    const [anna] = savedAt(area);
    const [binh] = savedAt(justInside);
    savedAt(justOutside);
    const [emma, gone] = savedAt(area, 2);
    optedOut.add(emma);
    closed.add(gone);
    const chi = resident(); // past reporter only
    await report(chi, justInside);
    await report(anna, area); // saved location and report: one resident
    await notice(binh, DAY);

    const before = Date.now();
    const res = await send();
    expect(res.status).toBe(201);
    expect(res.body.data).toEqual({
      spot_count: 3,
      notified_count: 2,
      skipped_count: 1,
      next_allowed_at: expect.any(String),
    });

    const rows = await prisma.areaVerificationInvitation.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ areaId: area.id, version: RUN, sentBy: ADMIN, notifiedCount: 2, skippedCount: 1 });
    expect([...rows[0].cellKeys].sort()).toEqual(OPEN_KEYS);
    expect(rows[0].createdAt.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(res.body.data.next_allowed_at).toBe(new Date(rows[0].createdAt.getTime() + 7 * DAY).toISOString());

    const all = await events();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({
      aggregateId: rows[0].id,
      eventType: "WEBSITE_NOTIFICATION",
      payload: { kind: "AREA_VERIFY_INVITE", payload: { areaName: area.name } },
    });
    expect(all[0].dedupKey).toMatch(new RegExp(`^AREA_VERIFY_INVITE:${rows[0].id}:\\d+$`));
    expect(await recipients()).toEqual([anna, chi].sort());

    const notices = await prisma.residentVerifyNotice.findMany();
    expect(notices.map((n) => n.userId).sort()).toEqual([anna, binh, chi].sort());
    expect(notices.find((n) => n.userId === binh)!.notifiedAt.getTime()).toBeLessThan(before - DAY + 1000);

    expect((await view()).last_invitation).toEqual({
      created_at: rows[0].createdAt.toISOString(),
      sent_by_name: "Admin An",
      forecast_version: RUN,
      spot_count: 3,
      notified_count: 2,
      skipped_count: 1,
    });
  });

  it("asks identity for a 5 km buffer of the area, and for active accounts only", async () => {
    const [anna] = savedAt(area);
    expect((await send()).status).toBe(201);
    expect(polygonCalls).toHaveLength(1);
    const rings = polygonCalls[0];
    for (const ring of rings) expect(ring[0]).toEqual(ring[ring.length - 1]);
    expect(rings.some((ring) => inRing(justInside, ring))).toBe(true);
    expect(rings.some((ring) => inRing(justOutside, ring))).toBe(false);
    expect(filterCalls).toEqual([{ kind: "AREA_VERIFY_INVITE", userIds: [anna], activeOnly: true }]);
  });

  it("does not take a rejected, deleted or farther report as living nearby", async () => {
    const counted = resident();
    await report(counted, justInside);
    await report(resident(), area, { status: 2 });
    await report(resident(), area, { deletedAt: new Date() });
    await report(resident(), justOutside);
    await report(null, area);
    expect((await send()).body.data).toMatchObject({ notified_count: 1, skipped_count: 0 });
    expect(await recipients()).toEqual([counted]);
  });

  it("notifies a resident again once 7 days have passed", async () => {
    const [anna] = savedAt(area);
    await notice(anna, 7 * DAY + 60_000);
    expect((await send()).body.data).toMatchObject({ notified_count: 1, skipped_count: 0 });
    const [row] = await prisma.residentVerifyNotice.findMany();
    expect(row.notifiedAt.getTime()).toBeGreaterThan(Date.now() - 60_000);
  });

  it("records an invitation that reaches nobody and leaves the area free", async () => {
    const res = await send();
    expect(res.status).toBe(201);
    expect(res.body.data).toEqual({ spot_count: 7, notified_count: 0, skipped_count: 0, next_allowed_at: null });
    expect(await events()).toEqual([]);
    expect(await view()).toMatchObject({ blocked_reason: null, next_allowed_at: null });

    const [anna] = savedAt(area);
    await notice(anna, DAY);
    expect((await send()).body.data).toEqual({ spot_count: 7, notified_count: 0, skipped_count: 1, next_allowed_at: null });
    expect(await events()).toEqual([]);
    expect(await prisma.areaVerificationInvitation.count()).toBe(2);
  });

  it("refuses within 7 days with the next date, and accepts after it", async () => {
    savedAt(area);
    expect((await send()).status).toBe(201);
    await age(7 * DAY - 60_000);
    const [first] = await prisma.areaVerificationInvitation.findMany();
    const next = new Date(first.createdAt.getTime() + 7 * DAY).toISOString();

    expect(await view()).toMatchObject({ blocked_reason: "COOLDOWN", next_allowed_at: next, unanswered_count: 7 });
    const refused = await send();
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ success: false, code: "AREA_INVITE_COOLDOWN", next_allowed_at: next });
    expect(await prisma.areaVerificationInvitation.count()).toBe(1);
    expect(await events()).toHaveLength(1);

    await age(120_000);
    expect((await send()).body.data).toMatchObject({ notified_count: 1 });
  });

  it("gives one invitation for two simultaneous sends about one area", async () => {
    const [anna] = savedAt(area);
    const results = await atOnce(
      (tx) => tx.$queryRaw`SELECT id FROM areas WHERE id = ${area.id} FOR UPDATE`,
      () => [send(), send(area, randomUUID())],
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(results.find((r) => r.status === 409)!.body).toMatchObject({ code: "AREA_INVITE_COOLDOWN" });
    expect(await prisma.areaVerificationInvitation.count()).toBe(1);
    expect(await recipients()).toEqual([anna]);
  });

  it("notifies a shared resident once when two areas are invited at once", async () => {
    const [shared] = savedAt(area);
    await notice(shared, 8 * DAY);
    const results = await atOnce(
      (tx) => tx.$queryRaw`SELECT user_id FROM resident_verify_notices WHERE user_id = ${shared}::uuid FOR UPDATE`,
      () => [send(area), send(neighbour)],
    );
    expect(results.map((r) => r.status)).toEqual([201, 201]);
    expect(results.map((r) => r.body.data.notified_count).sort()).toEqual([0, 1]);
    expect(results.map((r) => r.body.data.skipped_count).sort()).toEqual([0, 1]);
    expect(await recipients()).toEqual([shared]);
  });
});

describe("a failure while writing the events", () => {
  it("answers 500 and leaves no invitation, claimed resident or event", async () => {
    const ids = savedAt(area, 150); // 2 events; the second one fails
    await notice(ids[0], 8 * DAY);
    const before = await prisma.residentVerifyNotice.findMany();
    const res = await withFailingOutbox(() => send());
    expect(res.status).toBe(500);
    expect(logged.join("\n")).toContain("outbox is down");
    expect(await prisma.areaVerificationInvitation.count()).toBe(0);
    expect(await prisma.residentVerifyNotice.findMany()).toEqual(before);
    expect(await prisma.outboxEvent.count()).toBe(0);
    // Nothing blocks a second attempt.
    expect((await send()).body.data).toMatchObject({ notified_count: 150, skipped_count: 0 });
  });
});

describe("why an invitation is unavailable", () => {
  /** An invitation that reached someone, so a wait is running. */
  async function invited() {
    savedAt(area);
    expect((await send()).status).toBe(201);
    const [row] = await prisma.areaVerificationInvitation.findMany();
    return new Date(row.createdAt.getTime() + 7 * DAY).toISOString();
  }

  it("says there is no forecast first, and still gives the running wait", async () => {
    const next = await invited();
    await activate(null);
    expect(await view()).toMatchObject({
      forecast_version: null,
      high_spot_count: 0,
      unanswered_count: 0,
      blocked_reason: "NO_FORECAST",
      next_allowed_at: next,
      last_invitation: { forecast_version: RUN },
    });
    const res = await send();
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "AREA_NO_SPOT_TO_VERIFY", next_allowed_at: next });
    expect(await prisma.areaVerificationInvitation.count()).toBe(1);
  });

  it("says no spot is left before the wait", async () => {
    const next = await invited();
    for (const spot of SPOTS) await vote(spot, "yes");
    expect(await view()).toMatchObject({ unanswered_count: 0, blocked_reason: "NO_SPOT_LEFT", next_allowed_at: next });
    const res = await send();
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "AREA_NO_SPOT_TO_VERIFY", next_allowed_at: next });
    expect(await prisma.areaVerificationInvitation.count()).toBe(1);
  });

  it("gives no date when no wait is running", async () => {
    for (const spot of SPOTS) await vote(spot, "yes");
    expect(await view()).toMatchObject({ blocked_reason: "NO_SPOT_LEFT", next_allowed_at: null });
    const res = await send();
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("AREA_NO_SPOT_TO_VERIFY");
    expect(res.body.next_allowed_at ?? null).toBeNull();
    await expectNothingRecorded();
  });
});

describe("prompts and forecasts", () => {
  const prompted = async () =>
    (await riskSiteService.unansweredNear(randomUUID(), area.lat, area.lng, 500))
      .map((p) => p.cellKey)
      .filter((k) => k.startsWith("it:a:"));

  it("asks invited spots first, once each, however often they are invited", async () => {
    await settle();
    expect((await prompted())[0]).toBe(key("linked")); // nearest High spot, not invited

    expect((await send()).status).toBe(201); // nobody to notify: the spots still open for prompts
    const first = await prompted();
    expect(first.slice(0, 3)).toEqual([key("weakNo"), key("open1"), key("open2")]);
    expect(first[3]).toBe(key("linked"));

    expect((await send()).status).toBe(201);
    expect(await prompted()).toEqual(first);
    expect(new Set(first).size).toBe(first.length);
  });

  it("keeps the spots and answers of an invitation with its forecast", async () => {
    await settle();
    expect((await send()).status).toBe(201);
    await seedRun(NEXT_RUN);
    await activate(NEXT_RUN);

    expect(await view()).toMatchObject({
      forecast_version: NEXT_RUN,
      high_spot_count: 7,
      has_trash_count: 0,
      no_trash_count: 0,
      disputed_count: 0,
      unanswered_count: 7,
      last_invitation: { forecast_version: RUN, spot_count: 3 },
    });
    // Nothing is invited in the new run, so the nearest spot comes first again.
    expect((await prompted())[0]).toBe(key("linked"));
    expect((await prisma.areaVerificationInvitation.findFirstOrThrow()).version).toBe(RUN);
  });
});

describe("resident lookups", () => {
  it("sends more than 500 candidates in batches, one after another, 100 residents per event", async () => {
    const ids = savedAt(area, 1201);
    const res = await send();
    expect(res.body.data).toMatchObject({ notified_count: 1201, skipped_count: 0 });
    expect(filterCalls.map((c) => c.userIds.length)).toEqual([500, 500, 201]);
    expect(filtersOverlapped).toBe(false);
    const all = await events();
    expect(all).toHaveLength(13);
    for (const e of all) expect((e.payload as { userIds: string[] }).userIds.length).toBeLessThanOrEqual(100);
    expect(new Set(all.map((e) => e.dedupKey)).size).toBe(13);
    expect(await recipients()).toEqual([...ids].sort());
  });

  it("also reads `userIds`", async () => {
    camelAnswers = true;
    savedAt(area);
    expect((await send()).body.data).toMatchObject({ notified_count: 1 });
  });

  const failure = (at: Call, status: number, body: object, n = 1) => () => {
    fault = (call, i) => (call === at && i === n ? { status, body } : undefined);
  };
  const error = { success: false };
  const noIds = { success: true, data: {} };

  it.each([
    ["the polygon lookup fails", failure("polygons", 500, error)],
    ["the polygon lookup says success: false", failure("polygons", 200, { success: false, data: { user_ids: [] } })],
    ["the polygon lookup answers without user_ids", failure("polygons", 200, noIds)],
    ["the preference filter fails", failure("filter", 500, error)],
    ["the preference filter answers without user_ids", failure("filter", 200, noIds)],
    ["the second batch fails", failure("filter", 500, error, 2)],
    ["the second batch answers without user_ids", failure("filter", 200, noIds, 2)],
    ["identity cannot be reached", () => void (process.env.IDENTITY_SERVICE_URL = "http://127.0.0.1:1")],
    ["identity is not configured", () => void delete process.env.IDENTITY_SERVICE_URL],
  ])("answers 503 and records and sends nothing when %s", async (_name, breakIt) => {
    savedAt(area, 600);
    // A past reporter too: an outage of the saved locations must not leave a partial send.
    await report(resident(), area);
    breakIt();
    const res = await send();
    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ success: false, code: "RESIDENT_LOOKUP_UNAVAILABLE" });
    await expectNothingRecorded();
  });
});
