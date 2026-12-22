/**
 * Admin support requests for an area (specs/028 US2), against a real Postgres + PostGIS. Identity is
 * a local stand-in that only answers the sender-name lookup. `areas` is never truncated.
 */
process.env.JWT_SECRET = process.env.JWT_SECRET || "it-jwt-secret";
// TEMP-ADMIN-OPEN: remove before release. A local .env may open the admin check; the 403 cases need it closed.
process.env.ADMIN_CHECK_OFF = "false";

import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import express from "express";
import jwt from "jsonwebtoken";
import { prisma, withFailingOutbox } from "./setup/test-db";
import areaRoutes from "../modules/area/area.routes";
import { errorHandler } from "../middleware/error.middleware";
import { camelCaseRequestBody, snakeCaseResponseBody } from "../middleware/case-transform.middleware";

const DAY = 24 * 60 * 60 * 1000;
const HANOI = { lat: 21.0285, lng: 105.8542 };

type Point = { lat: number; lng: number };
type Area = Point & { id: number; name: string };

/** `area` gets the requests; `empty` is far from it and has no report. */
let area: Area;
let empty: Area;
/** 4.9 km and 5.1 km east of the easternmost point of `area`. */
let justInside: Point;
let justOutside: Point;

const identity = express()
  .use(express.json())
  .post("/internal/v1/users/by-ids", (req, res) => {
    if (identityDown) return void res.status(500).json({ success: false });
    const users = (req.body.ids as string[])
      .filter((id) => id === ADMIN)
      .map((id) => ({ id, name: "Admin An", email: "an@x.dev" }));
    res.json({ success: true, data: { users } });
  });
let identityDown = false;
const ADMIN = randomUUID();

const app = express()
  .use(express.json(), camelCaseRequestBody, snakeCaseResponseBody)
  .use("/api/v1/admin/areas", areaRoutes)
  .use(errorHandler);

let server: ReturnType<typeof app.listen>;
let identityServer: ReturnType<typeof identity.listen>;
let base: string;

const token = (userId: string, role = "admin") =>
  jwt.sign({ userId, email: "it@x.dev", role }, process.env.JWT_SECRET!);

async function call(method: "GET" | "POST", url: string, body?: object, userId: string = ADMIN) {
  const res = await fetch(base + url, {
    method,
    headers: { authorization: `Bearer ${token(userId)}`, "content-type": "application/json" },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: (text.startsWith("{") ? JSON.parse(text) : text) as any };
}

async function get(url: string): Promise<any> {
  const res = await call("GET", url);
  expect(res.status).toBe(200);
  return res.body.data;
}

const send = (areaId: number, organizationIds: string[], note?: string, userId?: string) =>
  call("POST", `/${areaId}/support-requests`, { organization_ids: organizationIds, note }, userId);

/** An active organization with one owner, located at `at`. */
async function org(name: string, at: Point | null, extra: object = {}) {
  const owner = randomUUID();
  const created = await prisma.organization.create({
    data: {
      name,
      slug: `s-${randomUUID()}`,
      logoUrl: "https://example.com/l.png",
      status: 1,
      latitude: at?.lat,
      longitude: at?.lng,
      members: { create: { userId: owner, role: "OWNER", source: "INTERNAL" } },
      ...extra,
    },
  });
  return { id: created.id, name, slug: created.slug, owner };
}
type Org = Awaited<ReturnType<typeof org>>;

/** The database forbids this state, so its triggers are off for the one update. */
async function ownerless(name: string, at: Point) {
  const o = await org(name, at);
  await prisma.$transaction([
    prisma.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`),
    prisma.organizationMember.updateMany({ where: { organizationId: o.id }, data: { role: "MEMBER" } }),
  ]);
  ownerlessIds.push(o.id);
  return o;
}
const ownerlessIds: string[] = [];

async function campaign(organizationId: string, status: number, at: Point, pointExtra: object = {}) {
  await prisma.campaign.create({
    data: {
      title: `c${status}`,
      status,
      organizationId,
      meetingPoints: { create: [{ latitude: at.lat, longitude: at.lng, radiusKm: 1, ...pointExtra }] },
    },
  });
}

/** A request already in the database, `age` ms old. */
const past = (areaId: number, organizationId: string, age: number, extra: object = {}) =>
  prisma.areaSupportRequest.create({
    data: {
      areaId,
      organizationId,
      sentBy: ADMIN,
      approvedReportCount: 0,
      createdAt: new Date(Date.now() - age),
      ...extra,
    },
  });

const events = () =>
  prisma.outboxEvent.findMany({ where: { aggregateType: "area_support_request" } });

/** Eligible for `area`: located in it, or only through a meeting point. */
let near: Org;
let byMeetingPoint: Org;
let edge: Org;
/** Not eligible for `area`. */
let ineligible: Org[];
/** Located in `empty`. */
let elsewhere: Org;

beforeAll(async () => {
  server = app.listen(0);
  identityServer = identity.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/admin/areas`;
  process.env.IDENTITY_SERVICE_URL = `http://127.0.0.1:${(identityServer.address() as AddressInfo).port}`;
  process.env.INTERNAL_IDENTITY_API_KEY = "it-identity-key";

  await prisma.$executeRawUnsafe(
    `TRUNCATE outbox_events, reports, campaigns, organizations, risk_model_runs RESTART IDENTITY CASCADE`,
  );
  [area] = await prisma.$queryRaw<Area[]>`
    SELECT id, name, ST_Y(ST_PointOnSurface(geom)) AS lat, ST_X(ST_PointOnSurface(geom)) AS lng
    FROM areas WHERE id = area_id_at(10.7769, 106.7009)`;
  [empty] = await prisma.$queryRaw<Area[]>`
    SELECT b.id, b.name, ST_Y(ST_PointOnSurface(b.geom)) AS lat, ST_X(ST_PointOnSurface(b.geom)) AS lng
    FROM areas a JOIN areas b ON ST_Distance(a.geom::geography, b.geom::geography) > 20000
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

  near = await org("Alpha", area);
  edge = await org("Bravo", justInside);
  // No location of its own; a campaign awaiting completion approval still counts as upcoming.
  byMeetingPoint = await org("Charlie", null);
  await campaign(byMeetingPoint.id, 7, area);

  const completedOnly = await org("Far completed", HANOI);
  await campaign(completedOnly.id, 17, area);
  const deletedPoint = await org("Far deleted point", HANOI);
  await campaign(deletedPoint.id, 27, area, { deletedAt: new Date() });
  ineligible = [
    await org("Far", justOutside),
    completedOnly,
    deletedPoint,
    await org("Inactive", area, { status: 2 }),
    await org("Deleted", area, { deletedAt: new Date() }),
    await ownerless("Ownerless", area),
  ];
  elsewhere = await org("Delta", empty);

  // `area`: 2 approved reports outside a campaign. Awaiting moderation and held ones do not count.
  const held = await prisma.campaign.create({ data: { title: "held", status: 17, organizationId: near.id } });
  for (const extra of [{ status: 21 }, { status: 21 }, { status: 12 }, { status: 21, campaignId: held.id }]) {
    await prisma.report.create({
      data: { title: "r", latitude: area.lat, longitude: area.lng, ...extra },
    });
  }
});

beforeEach(async () => {
  identityDown = false;
  await prisma.areaSupportRequest.deleteMany();
  await prisma.outboxEvent.deleteMany();
});

afterAll(async () => {
  server?.close();
  identityServer?.close();
  // RESTRICT foreign keys: left behind, these rows would break other suites' cleanup.
  await prisma.areaSupportRequest.deleteMany();
  await prisma.organization.updateMany({ where: { id: { in: ownerlessIds } }, data: { deletedAt: new Date() } });
  await prisma.$disconnect();
});

describe("guard", () => {
  it("answers 401 without a token and 403 to a non-admin on all three routes", async () => {
    for (const [method, path] of [
      ["GET", "organizations"],
      ["GET", "support-requests"],
      ["POST", "support-requests"],
    ]) {
      const url = `${base}/${area.id}/${path}`;
      expect((await fetch(url, { method })).status).toBe(401);
      const res = await fetch(url, { method, headers: { authorization: `Bearer ${token(ADMIN, "user")}` } });
      expect(res.status).toBe(403);
      expect(await res.json()).not.toHaveProperty("data");
    }
    expect(await prisma.areaSupportRequest.count()).toBe(0);
  });
});

describe("GET /:areaId/organizations", () => {
  const item = (o: Org, recent = 0) => ({
    id: o.id,
    name: o.name,
    logo_url: "https://example.com/l.png",
    recent_request_count: recent,
    last_asked_at: null,
    next_allowed_at: null,
  });

  it("lists organizations near by location or by an upcoming campaign, by name", async () => {
    expect(await get(`/${area.id}/organizations`)).toEqual({
      items: [item(near), item(edge), item(byMeetingPoint)],
    });
  });

  it("counts the last 7 days in all areas, sorts by it and marks a running wait", async () => {
    // Two recent requests about another area do not block `near`; an 8-day-old one is not counted.
    await past(empty.id, near.id, DAY);
    await past(empty.id, near.id, 2 * DAY);
    await past(area.id, near.id, 8 * DAY);
    const asked = await past(area.id, edge.id, DAY);
    expect((await get(`/${area.id}/organizations`)).items).toEqual([
      item(byMeetingPoint),
      {
        ...item(edge, 1),
        last_asked_at: asked.createdAt.toISOString(),
        next_allowed_at: new Date(asked.createdAt.getTime() + 7 * DAY).toISOString(),
      },
      item(near, 2),
    ]);
    expect((await send(area.id, [near.id])).status).toBe(201);
  });

  it("answers 404 for an unknown area on all three routes", async () => {
    for (const res of [
      await call("GET", "/999999999/organizations"),
      await call("GET", "/999999999/support-requests"),
      await send(999999999, [near.id]),
    ]) {
      expect(res.status).toBe(404);
      expect(res.body).toMatchObject({ code: "NOT_FOUND" });
    }
  });
});

describe("POST /:areaId/support-requests", () => {
  it("records sender, date, area and count, and writes one event per organization", async () => {
    const before = Date.now();
    const res = await send(area.id, [near.id, edge.id], "  Cuối tuần này được không  ");
    expect(res.status).toBe(201);
    expect(res.body.data.skipped).toEqual([]);
    const rows = await prisma.areaSupportRequest.findMany();
    expect(rows).toHaveLength(2);
    const all = await events();
    expect(all).toHaveLength(2);
    for (const o of [near, edge]) {
      const row = rows.find((r) => r.organizationId === o.id)!;
      expect(res.body.data.sent).toContainEqual({ id: row.id, organization_id: o.id, organization_name: o.name });
      expect(row).toMatchObject({
        areaId: area.id,
        sentBy: ADMIN,
        note: "Cuối tuần này được không",
        approvedReportCount: 2,
      });
      expect(row.createdAt.getTime()).toBeGreaterThanOrEqual(before - 1000);
      expect(all.find((e) => e.aggregateId === row.id)).toMatchObject({
        eventType: "WEBSITE_NOTIFICATION",
        dedupKey: `AREA_SUPPORT_REQUEST:${row.id}`,
        payload: {
          kind: "AREA_SUPPORT_REQUEST",
          userIds: [o.owner],
          payload: {
            areaName: area.name,
            approvedReportCount: "2",
            note: "Cuối tuần này được không",
            organizationId: o.id,
            organizationName: o.name,
            organizationSlug: o.slug,
          },
        },
      });
    }
  });

  it("sends an empty count when no approved report waits, and stores a blank note as NULL", async () => {
    expect((await send(empty.id, [elsewhere.id], "   ")).status).toBe(201);
    expect(await prisma.areaSupportRequest.findFirst()).toMatchObject({ note: null, approvedReportCount: 0 });
    expect((await events())[0].payload).toMatchObject({ payload: { approvedReportCount: "", note: "" } });
  });

  it("accepts a note of 500 characters after trimming and refuses 501", async () => {
    const tooLong = await send(area.id, [near.id], "a".repeat(501));
    expect(tooLong.status).toBe(400);
    expect(tooLong.body).toMatchObject({ code: "VALIDATION_ERROR" });
    expect(await prisma.areaSupportRequest.count()).toBe(0);
    expect((await send(area.id, [near.id], `  ${"a".repeat(500)}  `)).status).toBe(201);
    expect((await prisma.areaSupportRequest.findFirst())!.note).toBe("a".repeat(500));
  });

  it("refuses an empty, repeated, oversized or malformed list", async () => {
    for (const ids of [[], [near.id, near.id], Array.from({ length: 101 }, () => randomUUID()), ["x"]]) {
      expect((await send(area.id, ids)).status).toBe(400);
    }
    expect(await prisma.areaSupportRequest.count()).toBe(0);
  });

  it("refuses within 7 days with 409 and accepts after 7 days", async () => {
    const recent = await past(area.id, near.id, 7 * DAY - 60_000);
    const refused = await send(area.id, [near.id]);
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({
      success: false,
      code: "AREA_SUPPORT_NOT_SENT",
      skipped: [
        {
          organization_id: near.id,
          reason: "ALREADY_ASKED",
          next_allowed_at: new Date(recent.createdAt.getTime() + 7 * DAY).toISOString(),
        },
      ],
    });
    expect(await events()).toEqual([]);

    await prisma.areaSupportRequest.update({
      where: { id: recent.id },
      data: { createdAt: new Date(Date.now() - 7 * DAY - 60_000) },
    });
    expect((await send(area.id, [near.id])).status).toBe(201);
    expect(await prisma.areaSupportRequest.count()).toBe(2);
  });

  it("skips what is no longer eligible and sends the rest", async () => {
    const turned = await org("Turned inactive", area);
    await prisma.organization.update({ where: { id: turned.id }, data: { status: 2 } });
    const unknown = randomUUID();
    const skippedIds = [turned.id, unknown, ...ineligible.map((o) => o.id)];
    const res = await send(area.id, [near.id, ...skippedIds]);
    expect(res.status).toBe(201);
    expect(res.body.data.sent.map((s: any) => s.organization_id)).toEqual([near.id]);
    expect(res.body.data.skipped).toHaveLength(skippedIds.length);
    for (const id of skippedIds) {
      expect(res.body.data.skipped).toContainEqual(
        expect.objectContaining({ organization_id: id, reason: "NOT_ELIGIBLE" }),
      );
    }
    expect(await prisma.areaSupportRequest.count()).toBe(1);
    expect(await events()).toHaveLength(1);
  });

  it("answers 500 and records nothing when an event cannot be written", async () => {
    const res = await withFailingOutbox(() => send(area.id, [near.id, edge.id]));
    expect(res.status).toBe(500);
    expect(await prisma.areaSupportRequest.count()).toBe(0);
    expect(await events()).toEqual([]);
    expect((await send(area.id, [near.id, edge.id])).status).toBe(201);
  });

  it("gives one row and one event for two simultaneous sends; the loser gets 409", async () => {
    let responses!: Promise<Awaited<ReturnType<typeof send>>[]>;
    let blocked = 0;
    // Hold the area row until both requests are waiting on it, so they really overlap.
    await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM areas WHERE id = ${area.id} FOR UPDATE`;
        responses = Promise.all([
          send(area.id, [near.id]),
          send(area.id, [near.id], undefined, randomUUID()),
        ]);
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
    const results = await responses;
    expect(blocked).toBe(2);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(results.find((r) => r.status === 409)!.body).toMatchObject({
      code: "AREA_SUPPORT_NOT_SENT",
      skipped: [expect.objectContaining({ organization_id: near.id, reason: "ALREADY_ASKED" })],
    });
    expect(await prisma.areaSupportRequest.count()).toBe(1);
    expect(await events()).toHaveLength(1);
  });
});

describe("GET /:areaId/support-requests", () => {
  it("lists this area's requests newest first, by cursor, with the sender's name", async () => {
    const oldest = await past(area.id, near.id, 20 * DAY, { note: "n", approvedReportCount: 3 });
    const middle = await past(area.id, edge.id, 10 * DAY, { sentBy: randomUUID() });
    const newest = await past(area.id, near.id, DAY);
    await past(empty.id, elsewhere.id, DAY);

    const first = await get(`/${area.id}/support-requests?limit=2`);
    expect(first.items.map((r: any) => r.id)).toEqual([newest.id, middle.id]);
    // identity does not know the middle sender.
    expect(first.items.map((r: any) => r.sent_by_name)).toEqual(["Admin An", null]);
    expect(first.next_cursor).toEqual(expect.any(String));

    const second = await get(`/${area.id}/support-requests?limit=2&cursor=${encodeURIComponent(first.next_cursor)}`);
    expect(second).toEqual({
      items: [
        {
          id: oldest.id,
          organization_id: near.id,
          organization_name: near.name,
          sent_by_name: "Admin An",
          note: "n",
          approved_report_count: 3,
          created_at: oldest.createdAt.toISOString(),
        },
      ],
      next_cursor: null,
    });
  });

  it("still answers, with null names, when identity fails", async () => {
    await past(area.id, near.id, DAY);
    identityDown = true;
    const data = await get(`/${area.id}/support-requests`);
    expect(data.items).toEqual([expect.objectContaining({ organization_name: near.name, sent_by_name: null })]);
  });

  it("refuses a bad limit", async () => {
    for (const q of ["limit=0", "limit=101", "limit=abc"]) {
      expect((await call("GET", `/${area.id}/support-requests?${q}`)).status).toBe(400);
    }
  });
});
