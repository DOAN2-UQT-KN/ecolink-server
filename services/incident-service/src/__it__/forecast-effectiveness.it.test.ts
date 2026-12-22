/**
 * Admin forecast effectiveness (specs/028 US5), against a real Postgres + PostGIS. Two published runs
 * (`v1`, then the active `v2`) and one imported in between without activation, over the same 40 cells.
 */
process.env.JWT_SECRET = process.env.JWT_SECRET || "it-jwt-secret";
// TEMP-ADMIN-OPEN: remove before release. A local .env may open the admin check; the 403 cases need it closed.
process.env.ADMIN_CHECK_OFF = "false";

import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import express from "express";
import jwt from "jsonwebtoken";
import { prisma } from "./setup/test-db";
import { adminRiskSiteRouter } from "../modules/risk_site/risk-site.routes";
import { errorHandler } from "../middleware/error.middleware";
import { camelCaseRequestBody, snakeCaseResponseBody } from "../middleware/case-transform.middleware";

const DAY = 24 * 60 * 60 * 1000;
const T1 = new Date(Date.now() - 60 * DAY);
const BETWEEN = new Date(Date.now() - 45 * DAY);
const T2 = new Date(Date.now() - 30 * DAY);

/**
 * Cell i (1..40) has risk i/100, so in each run: high is 36..40 (5 cells), medium 20..35 (16), low
 * 1..19 (19). The centres are 550 m apart, more than one 250 m cell.
 */
const at = (i: number) => ({ lat: 10.7, lng: 106.6 + i * 0.005 });
const HIGH = at(40);
const MEDIUM = at(25);
const LOW = at(5);

const app = express()
  .use(express.json(), camelCaseRequestBody, snakeCaseResponseBody)
  .use("/api/v1/admin/risk-sites", adminRiskSiteRouter)
  .use(errorHandler);

let server: ReturnType<typeof app.listen>;
let base: string;

const token = (role: string) =>
  jwt.sign({ userId: randomUUID(), email: "it@x.dev", role }, process.env.JWT_SECRET!);

async function call(query = "", role: string | null = "admin") {
  const res = await fetch(`${base}/effectiveness${query}`, {
    headers: role ? { authorization: `Bearer ${token(role)}` } : {},
  });
  return { status: res.status, body: (await res.json()) as any };
}

async function get(query = ""): Promise<any> {
  const res = await call(query);
  expect(res.status).toBe(200);
  return res.body.data;
}

async function run(version: string, importedAt: Date, publishedAt: Date | null, isActive = false) {
  await prisma.riskModelRun.create({
    data: { version, gridSizeM: 250, cellCount: 40, importedAt, publishedAt, isActive },
  });
  for (let i = 1; i <= 40; i++) {
    const { lat, lng } = at(i);
    await prisma.$executeRaw`
      INSERT INTO risk_cells (version, cell_key, center_lat, center_lng, risk)
      VALUES (${version}, grid_cell_key(${lat}::float8, ${lng}::float8, 250), ${lat}, ${lng}, ${i / 100})`;
  }
}

const activate = (version: string) =>
  prisma.$transaction([
    prisma.riskModelRun.updateMany({ data: { isActive: false } }),
    prisma.riskModelRun.update({ where: { version }, data: { isActive: true } }),
  ]);

/** A verified report, unless `extra` says otherwise. */
const report = (point: { lat: number; lng: number }, createdAt: Date, extra: object = {}) =>
  prisma.report.create({
    data: {
      title: "r",
      latitude: point.lat,
      longitude: point.lng,
      createdAt,
      isVerify: true,
      status: 21,
      ...extra,
    },
  });

/** Says the report was made from the prompt of that run. */
async function prompted(reportId: string, version: string, point: { lat: number; lng: number }) {
  await prisma.$executeRaw`
    INSERT INTO risk_cell_reports (report_id, version, cell_key, user_id)
    VALUES (${reportId}::uuid, ${version}, grid_cell_key(${point.lat}::float8, ${point.lng}::float8, 250),
            ${randomUUID()}::uuid)`;
}

async function votes(version: string, tier: string, yes: number, no: number) {
  await prisma.riskSiteVote.createMany({
    data: Array.from({ length: yes + no }, (_, i) => ({
      modelVersion: version,
      cellKey: `250:${tier}`,
      promptedTier: tier,
      latitude: 10.7,
      longitude: 106.6,
      userId: randomUUID(),
      verdict: i < yes ? "yes" : "no",
    })),
  });
}

const group = (counts: number[], shares: (number | null)[]) => ({
  record_count: counts.reduce((a, b) => a + b, 0),
  levels: ["high", "medium", "low"].map((level, i) => ({
    level,
    count: counts[i],
    share: shares[i] === null ? null : expect.closeTo(shares[i] as number, 3),
  })),
});

const listed = (version: string, from: Date, until: Date | null, isActive: boolean) => ({
  version,
  published_at: from.toISOString(),
  published_until: until && until.toISOString(),
  is_active: isActive,
});

beforeAll(async () => {
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/admin/risk-sites`;
  await prisma.$executeRawUnsafe(`TRUNCATE reports, risk_model_runs RESTART IDENTITY CASCADE`);

  await run("v1", T1, T1);
  await run("unpublished", BETWEEN, null);
  await run("v2", T2, T2, true);

  // v1's period: 29 reports that count (10 high, 10 medium, 9 low).
  const inV1 = new Date(T1.getTime() + DAY);
  for (let i = 0; i < 10; i++) await report(HIGH, i === 0 ? T1 : inV1);
  for (let i = 0; i < 10; i++) await report(MEDIUM, inV1);
  // Imported after the unpublished run: that run ends no period.
  for (let i = 0; i < 9; i++) await report(LOW, new Date(BETWEEN.getTime() + DAY));

  await prompted((await report(HIGH, inV1)).id, "v1", HIGH);
  await report(HIGH, inV1, { isVerify: false });
  await report(HIGH, inV1, { status: 2 });
  await report(HIGH, inV1, { deletedAt: new Date() });
  await report({ lat: 21.0285, lng: 105.8542 }, inV1); // outside the grid
  await report(HIGH, new Date(T1.getTime() - 1));

  // v2's period: one exactly at its publication, one today.
  await report(HIGH, T2);
  await report(MEDIUM, new Date());

  await votes("v2", "high", 12, 18);
  await votes("v2", "medium", 9, 20);
  await votes("v1", "low", 1, 0);
});

afterAll(async () => {
  server?.close();
  await prisma.$disconnect();
});

describe("GET /effectiveness", () => {
  it("answers 401 without a token and 403 to a non-admin, also with a bad version", async () => {
    expect((await call("", null)).status).toBe(401);
    for (const query of ["", `?version=${"x".repeat(41)}`]) {
      const res = await call(query, "user");
      expect(res.status).toBe(403);
      expect(res.body).not.toHaveProperty("data");
    }
  });

  it("answers 400 to an admin for a version over 40 characters", async () => {
    expect((await call(`?version=${"x".repeat(41)}`)).status).toBe(400);
  });

  it("defaults to the active run and lists published runs only, newest first", async () => {
    const data = await get();
    expect(data).toMatchObject({ version: "v2", min_records: 30 });
    expect(data.runs).toEqual([listed("v2", T2, null, true), listed("v1", T1, T2, false)]);
  });

  it("gives the share of all spots per level and answers per level, null under 30 records", async () => {
    const data = await get();
    expect(data.spots).toEqual(group([5, 16, 19], [0.125, 0.4, 0.475]));
    expect(data.answers).toEqual([
      { level: "high", record_count: 30, trash_count: 12, share: 0.4 },
      { level: "medium", record_count: 29, trash_count: 9, share: null },
      { level: "low", record_count: 0, trash_count: 0, share: null },
    ]);
  });

  it("counts a report at the next publication for the newer run only, and keeps the latest open", async () => {
    expect((await get("?version=v2")).reports).toEqual(group([1, 1, 0], [null, null, null]));
  });

  it("answers for an earlier run, with no share under 30 reports and shares from 30", async () => {
    const data = await get("?version=v1");
    expect(data.version).toBe("v1");
    expect(data.reports).toEqual(group([10, 10, 9], [null, null, null]));
    expect(data.answers[2]).toEqual({ level: "low", record_count: 1, trash_count: 1, share: null });

    // Prompted by another run, so it counts for this one.
    await prompted((await report(LOW, new Date(T2.getTime() - 1))).id, "v2", LOW);
    expect((await get("?version=v1")).reports).toEqual(group([10, 10, 10], [1 / 3, 1 / 3, 1 / 3]));
  });

  it("answers 404 for an unknown or unpublished run", async () => {
    for (const version of ["nope", "unpublished"]) {
      expect((await call(`?version=${version}`)).status).toBe(404);
    }
  });

  it("defaults to the active published run, else to the newest published one", async () => {
    await activate("v1");
    expect((await get()).version).toBe("v1");

    await activate("unpublished");
    const data = await get();
    expect(data.version).toBe("v2");
    expect(data.runs).toEqual([listed("v2", T2, null, false), listed("v1", T1, T2, false)]);
    expect((await call("?version=unpublished")).status).toBe(404);
  });

  it("answers with empty groups when there is no run", async () => {
    await prisma.$executeRawUnsafe(`TRUNCATE risk_model_runs CASCADE`);
    expect(await get()).toEqual({
      runs: [],
      version: null,
      min_records: 30,
      reports: null,
      spots: null,
      answers: null,
    });
  });
});
