/**
 * Pollution and cleanup history of an area (specs/028 US4), against a real Postgres + PostGIS.
 * Months are Vietnam calendar months counted back from the current one. `areas` is never truncated.
 */
process.env.JWT_SECRET = process.env.JWT_SECRET || "it-jwt-secret";
// TEMP-ADMIN-OPEN: remove before release. A local .env may open the admin check; the 403 cases need it closed.
process.env.ADMIN_CHECK_OFF = "false";

import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import express from "express";
import jwt from "jsonwebtoken";
import { prisma } from "./setup/test-db";
import areaRoutes from "../modules/area/area.routes";
import { errorHandler } from "../middleware/error.middleware";
import { camelCaseRequestBody, snakeCaseResponseBody } from "../middleware/case-transform.middleware";

/** Vietnam is UTC+7 all year. */
const VN_MS = 7 * 60 * 60 * 1000;
const now = new Date(Date.now() + VN_MS);
const [YEAR, MONTH] = [now.getUTCFullYear(), now.getUTCMonth()];

/** The instant of a Vietnam wall clock, `ago` months back. Day 0 = last day of the month before. */
const vn = (ago: number, day = 15, hour = 12, minute = 0) =>
  new Date(Date.UTC(YEAR, MONTH - ago, day, hour, minute) - VN_MS);
/** Just before midnight on the last day of the month `ago` months back. */
const monthEnd = (ago: number) => vn(ago - 1, 0, 23, 30);
/** Just after midnight on the 1st; in UTC this is still the month before. */
const monthStart = (ago: number) => vn(ago, 1, 0, 30);
/** "YYYY-MM" of the month `ago` months back. */
const month = (ago: number) => new Date(Date.UTC(YEAR, MONTH - ago, 1)).toISOString().slice(0, 7);

type Area = { id: number; lat: number; lng: number };

/** `area` has the history; `other` shares shifts with it; `old` has one report, 4 months back. */
let area: Area;
let other: Area;
let old: Area;

const app = express()
  .use(express.json(), camelCaseRequestBody, snakeCaseResponseBody)
  .use("/api/v1/admin/areas", areaRoutes)
  .use(errorHandler);
let server: ReturnType<typeof app.listen>;
let base: string;

const bearer = (role = "admin") => ({
  authorization: `Bearer ${jwt.sign({ userId: randomUUID(), email: "it@x.dev", role }, process.env.JWT_SECRET!)}`,
});

async function call(url: string, headers: Record<string, string> = bearer()) {
  const res = await fetch(base + url, { headers });
  const text = await res.text();
  return { status: res.status, body: (text.startsWith("{") ? JSON.parse(text) : text) as any };
}

async function get(url: string): Promise<any> {
  const res = await call(url);
  expect(res.status).toBe(200);
  return res.body.data;
}

/** A verified, approved report in `at`, unless `extra` says otherwise. */
async function report(at: Area, createdAt: Date, extra: object = {}) {
  await prisma.report.create({
    data: { title: "r", latitude: at.lat, longitude: at.lng, status: 21, isVerify: true, createdAt, ...extra },
  });
}

/** One 100 m cell whose centre is inside `at`. */
async function cell(cellKey: string, at: Area) {
  await prisma.gridCell.create({
    data: { cellKey, gridSizeM: 100, cellX: 0, cellY: 0, centerLat: at.lat, centerLng: at.lng },
  });
  return cellKey;
}

type CellRow = [cellKey: string, outcome: "cleaned" | "partial", reportCount: number];

/** One campaign shift: a cleanup row per cell, all at `cleanedAt`. */
async function shift(campaign: { id: string; title: string }, cleanedAt: Date, rows: CellRow[]) {
  const shiftId = randomUUID();
  await prisma.gridCellCleanup.createMany({
    data: rows.map(([cellKey, outcome, reportCount]) => ({
      cellKey,
      outcome,
      reportCount,
      shiftId,
      campaignId: campaign.id,
      cleanedAt,
    })),
  });
  /** The list item an area shows for this shift. */
  return (outcome: "cleaned" | "partial", reportCount: number) => ({
    campaign_id: campaign.id,
    campaign_title: campaign.title,
    shift_id: shiftId,
    cleaned_at: cleanedAt.toISOString(),
    outcome,
    report_count: reportCount,
  });
}

/** Expected items of `area` and `other`, by shift. */
let justAfterMidnight: object;
let justBeforeMidnight: object;
let fourAgo: object[];
let thirteenAgo: object;
let otherItems: object[];

beforeAll(async () => {
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/admin/areas`;

  await prisma.$executeRawUnsafe(
    `TRUNCATE reports, campaigns, organizations, grid_cells RESTART IDENTITY CASCADE`,
  );
  [area] = await prisma.$queryRaw<Area[]>`
    SELECT id, ST_Y(ST_PointOnSurface(geom)) AS lat, ST_X(ST_PointOnSurface(geom)) AS lng
    FROM areas WHERE id = area_id_at(10.7769, 106.7009)`;
  [other, old] = await prisma.$queryRaw<Area[]>`
    SELECT id, ST_Y(ST_PointOnSurface(geom)) AS lat, ST_X(ST_PointOnSurface(geom)) AS lng
    FROM areas WHERE id <> ${area.id} ORDER BY id LIMIT 2`;

  // `area`, by months ago: 0:1, 1:1, 2:2, 3:1, 4:1, 8:1, 13:1, 25:1.
  for (const at of [vn(0, 1, 0, 0), monthStart(1), monthEnd(2), monthStart(2), monthEnd(3), vn(4), vn(8), vn(13), vn(25)]) {
    await report(area, at);
  }
  // Not verified reports: none of these counts.
  await report(area, vn(1), { isVerify: false });
  await report(area, vn(1), { deletedAt: new Date() });
  await report(area, vn(1), { status: 2 });
  await report(other, vn(1));
  await report(old, vn(4));

  const organization = await prisma.organization.create({
    data: {
      name: "Alpha",
      slug: `s-${randomUUID()}`,
      logoUrl: "https://example.com/l.png",
      status: 1,
      members: { create: { userId: randomUUID(), role: "OWNER", source: "INTERNAL" } },
    },
  });
  const campaign = (title: string) =>
    prisma.campaign.create({ data: { title, status: 17, organizationId: organization.id } });
  const river = await campaign("River");
  const canal = await campaign("Canal");

  const a1 = await cell("it-hist-a1", area);
  const a2 = await cell("it-hist-a2", area);
  const b1 = await cell("it-hist-b1", other);

  // Spans both areas: all of `area`'s cells cleaned, `other`'s only partly.
  const s1 = await shift(river, monthStart(1), [[a1, "cleaned", 2], [a2, "cleaned", 1], [b1, "partial", 5]]);
  // Spans both areas the other way round.
  const s2 = await shift(canal, monthEnd(2), [[a1, "partial", 1], [a2, "cleaned", 2], [b1, "cleaned", 7]]);
  // Two shifts at the same instant, one of the same campaign as s1.
  const s3 = await shift(river, vn(4), [[a1, "cleaned", 4]]);
  const s4 = await shift(canal, vn(4), [[a2, "partial", 0]]);
  const s5 = await shift(canal, vn(13), [[a1, "cleaned", 1]]);
  await shift(river, vn(25), [[a1, "cleaned", 1]]);

  justAfterMidnight = s1("cleaned", 3);
  justBeforeMidnight = s2("partial", 3);
  fourAgo = [s3("cleaned", 4), s4("partial", 0)];
  thirteenAgo = s5("cleaned", 1);
  otherItems = [s1("partial", 5), s2("cleaned", 7)];
});

afterAll(async () => {
  server?.close();
  await prisma.$disconnect();
});

describe("guard", () => {
  it("answers 401 without a token and 403 to a non-admin, before looking at the request", async () => {
    for (const path of ["history", "cleanups", "history?months=7", "cleanups?limit=0"]) {
      const url = `/${area.id}/${path}`;
      expect((await call(url, {})).status).toBe(401);
      const res = await call(url, bearer("user"));
      expect(res.status).toBe(403);
      expect(res.body).toMatchObject({ code: "FORBIDDEN" });
      expect(res.body).not.toHaveProperty("data");
    }
  });
});

describe("GET /:areaId/history", () => {
  /** The expected `months`, oldest first, from counts keyed by months ago. */
  const series = (length: number, reports: Record<number, number>, cleanups: Record<number, number>) =>
    Array.from({ length }, (_, i) => length - 1 - i).map((ago) => ({
      month: month(ago),
      report_count: reports[ago] ?? 0,
      cleanup_count: cleanups[ago] ?? 0,
    }));
  const reports = { 0: 1, 1: 1, 2: 2, 3: 1, 4: 1, 8: 1, 13: 1 };
  const cleanups = { 1: 1, 2: 1, 4: 2, 13: 1 };

  it("gives 12 zero-filled Vietnam months by default, oldest first", async () => {
    const data = await get(`/${area.id}/history`);
    expect(data).toEqual({
      from: expect.any(String),
      to: expect.any(String),
      total_reports: 7,
      total_cleanups: 4,
      months: series(12, reports, cleanups),
    });
    expect(await get(`/${area.id}/history?months=12`)).toEqual(data);
  });

  it.each([
    [3, 4, 2],
    [6, 6, 4],
    [24, 8, 5],
  ])("covers only the chosen %i months", async (months, totalReports, totalCleanups) => {
    expect(await get(`/${area.id}/history?months=${months}`)).toMatchObject({
      total_reports: totalReports,
      total_cleanups: totalCleanups,
      months: series(months, reports, cleanups),
    });
  });

  it("counts a shift spanning two areas in each of them", async () => {
    expect(await get(`/${other.id}/history?months=3`)).toMatchObject({
      total_reports: 1,
      total_cleanups: 2,
      months: series(3, { 1: 1 }, { 1: 1, 2: 1 }),
    });
  });

  it("gives zeros for a period without records", async () => {
    expect(await get(`/${old.id}/history?months=3`)).toMatchObject({
      total_reports: 0,
      total_cleanups: 0,
      months: series(3, {}, {}),
    });
    expect((await get(`/${old.id}/history?months=6`)).total_reports).toBe(1);
  });
});

describe("GET /:areaId/cleanups", () => {
  it("lists one cleanup per campaign shift, newest first, 12 months by default", async () => {
    const data = await get(`/${area.id}/cleanups`);
    expect(data.next_cursor).toBeNull();
    expect(data.items.slice(0, 2)).toEqual([justAfterMidnight, justBeforeMidnight]);
    // The two shifts of the same instant may come in either order.
    expect(data.items).toHaveLength(4);
    expect(data.items.slice(2)).toEqual(expect.arrayContaining(fourAgo));
  });

  it("covers only the chosen period", async () => {
    expect((await get(`/${area.id}/cleanups?months=3`)).items).toEqual([justAfterMidnight, justBeforeMidnight]);
    expect((await get(`/${area.id}/cleanups?months=6`)).items).toHaveLength(4);
    const all = (await get(`/${area.id}/cleanups?months=24`)).items;
    expect(all).toHaveLength(5);
    expect(all[4]).toEqual(thirteenAgo);
  });

  it("gives each area of a shared shift its own outcome and report count", async () => {
    expect(await get(`/${other.id}/cleanups`)).toEqual({ items: otherItems, next_cursor: null });
  });

  it("pages by cursor without repeating or losing a shift", async () => {
    const items: unknown[] = [];
    let cursor: string | null = "";
    let pages = 0;
    while (cursor !== null && pages < 10) {
      const data: any = await get(
        `/${area.id}/cleanups?limit=1${cursor && `&cursor=${encodeURIComponent(cursor)}`}`,
      );
      expect(data.items).toHaveLength(1);
      items.push(...data.items);
      cursor = data.next_cursor;
      pages++;
    }
    expect(pages).toBe(4);
    expect(items).toEqual((await get(`/${area.id}/cleanups`)).items);
  });

  it("is empty for a period without cleanups", async () => {
    expect(await get(`/${old.id}/cleanups`)).toEqual({ items: [], next_cursor: null });
  });
});

describe("validation", () => {
  it("refuses another period or a bad limit with 400", async () => {
    const periods = ["months=0", "months=1", "months=13", "months=36", "months=abc", "months=", "months=3&months=6"];
    const urls = [
      ...periods.flatMap((q) => [`history?${q}`, `cleanups?${q}`]),
      "cleanups?limit=0",
      "cleanups?limit=101",
    ];
    for (const url of urls) {
      const res = await call(`/${area.id}/${url}`);
      expect([url, res.status]).toEqual([url, 400]);
      expect(res.body).toMatchObject({ code: "VALIDATION_ERROR" });
    }
  });

  it("answers 404 NOT_FOUND for an unknown area", async () => {
    for (const path of ["history", "cleanups"]) {
      const res = await call(`/999999999/${path}`);
      expect(res.status).toBe(404);
      expect(res.body).toMatchObject({ code: "NOT_FOUND" });
    }
  });
});
