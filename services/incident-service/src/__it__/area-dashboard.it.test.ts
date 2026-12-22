/**
 * Admin area dashboard (specs/028), against a real Postgres + PostGIS: the 168 areas of the
 * migration, one area per point, admin-only routes, and the risk import. `areas` is never truncated.
 * New columns are read with raw SQL.
 */
process.env.JWT_SECRET = process.env.JWT_SECRET || "it-jwt-secret";

import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { rmSync, writeFileSync, mkdtempSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import express from "express";
import jwt from "jsonwebtoken";
import { prisma } from "./setup/test-db";
import areaRoutes from "../modules/area/area.routes";
import { errorHandler } from "../middleware/error.middleware";
import { snakeCaseResponseBody } from "../middleware/case-transform.middleware";

/** Hanoi: inside Vietnam, so the import accepts it, but outside every HCMC area. */
const OUTSIDE = { lat: 21.0285, lng: 105.8542 };

async function areaIdAt(lat: number | null, lng: number | null): Promise<number | null> {
  const [row] = await prisma.$queryRaw<{ id: number | null }[]>`
    SELECT area_id_at(${lat}::float8, ${lng}::float8) AS id`;
  return row.id;
}

afterAll(async () => {
  await prisma.$disconnect();
});

describe("areas", () => {
  it("loads 168 areas", async () => {
    const [row] = await prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM areas`;
    expect(row.n).toBe(168);
  });

  it("gives a point on a shared border one area, always the same", async () => {
    const [p] = await prisma.$queryRaw<{ lat: number; lng: number }[]>`
      SELECT ST_Y(d.geom) AS lat, ST_X(d.geom) AS lng
      FROM areas a
      JOIN areas b ON a.id < b.id AND ST_Touches(a.geom, b.geom)
      CROSS JOIN LATERAL ST_DumpPoints(a.geom) d
      WHERE ST_Intersects(b.geom, d.geom)
      LIMIT 1`;
    const [covering] = await prisma.$queryRaw<{ lowest: number; n: number }[]>`
      SELECT min(id) AS lowest, count(*)::int AS n FROM areas
      WHERE ST_Covers(geom, ST_SetSRID(ST_MakePoint(${p.lng}::float8, ${p.lat}::float8), 4326))`;
    expect(covering.n).toBeGreaterThan(1);
    for (let i = 0; i < 3; i++) expect(await areaIdAt(p.lat, p.lng)).toBe(covering.lowest);
  });

  it("gives NULL outside every area or without a position", async () => {
    expect(await areaIdAt(OUTSIDE.lat, OUTSIDE.lng)).toBeNull();
    expect(await areaIdAt(null, 106.7)).toBeNull();
    expect(await areaIdAt(10.77, null)).toBeNull();
  });
});

describe("admin area routes", () => {
  const app = express().use("/api/v1/admin/areas", areaRoutes);
  let server: ReturnType<typeof app.listen>;
  let base: string;

  beforeAll(() => {
    server = app.listen(0);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/admin/areas`;
  });
  afterAll(() => {
    server.close();
  });

  const paths = ["", "/999999999/reports", "/999999999/campaigns", "/not-an-id/history?months=7"];
  const bearer = (role?: string) => ({
    authorization: `Bearer ${jwt.sign({ userId: randomUUID(), email: "it@x.dev", role }, process.env.JWT_SECRET!)}`,
  });

  it("answers 401 without a token or with a bad one", async () => {
    for (const p of paths) {
      expect((await fetch(base + p)).status).toBe(401);
      expect((await fetch(base + p, { headers: { authorization: "Bearer nope" } })).status).toBe(401);
    }
  });

  it("answers 403 FORBIDDEN and no data to a non-admin, before looking at the request", async () => {
    for (const headers of [bearer("user"), bearer()]) {
      for (const p of paths) {
        for (const method of ["GET", "POST"]) {
          const res = await fetch(base + p, { method, headers });
          const body = (await res.json()) as Record<string, unknown>;
          expect(res.status).toBe(403);
          expect(body).toMatchObject({ success: false, code: "FORBIDDEN" });
          expect(body).not.toHaveProperty("data");
        }
      }
    }
  });

  it("lets an admin token past the guard", async () => {
    const res = await fetch(base + "/no-such-route", { headers: bearer("Admin") });
    expect(res.status).toBe(404);
  });
});

describe("risk-cells import", () => {
  const versions = [`it-imp-${randomUUID().slice(0, 8)}`, `it-act-${randomUUID().slice(0, 8)}`];
  let dir: string;
  let csv: string;
  let areaId: number;

  beforeAll(async () => {
    dir = mkdtempSync(path.join(tmpdir(), "it-risk-"));
    csv = path.join(dir, "grid.csv");
    // Any point well inside one area.
    const [p] = await prisma.$queryRaw<{ lat: number; lng: number }[]>`
      SELECT ST_Y(ST_PointOnSurface(geom)) AS lat, ST_X(ST_PointOnSurface(geom)) AS lng
      FROM (SELECT ST_GeomFromText('POINT(106.7009 10.7769)', 4326) AS here) h
      JOIN areas ON ST_Covers(areas.geom, h.here)
      ORDER BY areas.id LIMIT 1`;
    areaId = (await areaIdAt(p.lat, p.lng))!;
    writeFileSync(csv, `lat,lon,risk\n${p.lat},${p.lng},0.9\n${OUTSIDE.lat},${OUTSIDE.lng},0.1\n`);
  });

  afterAll(async () => {
    await prisma.riskModelRun.deleteMany({ where: { version: { in: versions } } });
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  async function runImport(version: string, ...flags: string[]) {
    execFileSync("npx", ["ts-node", "scripts/risk-cells/import.ts", csv, version, ...flags], {
      cwd: path.join(__dirname, "../.."),
      env: process.env,
      stdio: "pipe",
    });
    const cells = await prisma.$queryRaw<{ area_id: number | null }[]>`
      SELECT area_id FROM risk_cells WHERE version = ${version} ORDER BY risk DESC`;
    const [run] = await prisma.$queryRaw<{ published_at: Date | null }[]>`
      SELECT published_at FROM risk_model_runs WHERE version = ${version}`;
    return { areaIds: cells.map((c) => c.area_id), publishedAt: run.published_at };
  }

  it("sets area_id and leaves the run unpublished", async () => {
    expect(await runImport(versions[0])).toEqual({ areaIds: [areaId, null], publishedAt: null });
  });

  it("sets published_at with --activate", async () => {
    const run = await runImport(versions[1], "--activate");
    expect(run.areaIds).toEqual([areaId, null]);
    expect(run.publishedAt).toBeInstanceOf(Date);
  });
});

describe("US1: GET /admin/areas and its lists", () => {
  const HIGH = 0.9;
  const MEDIUM = 0.5;
  const LOW = 0.1;
  const VERSION = `it-us1-${randomUUID().slice(0, 8)}`;
  const OLD_VERSION = `it-old-${randomUUID().slice(0, 8)}`;
  const PUBLISHED = "2026-11-25T02:00:00.000Z";

  interface Area {
    id: number;
    name: string;
    lat: number;
    lng: number;
  }
  /** One area per situation; see the seed below. */
  let a: Record<
    "verify" | "medium" | "backlog" | "pending" | "tieA" | "tieB" | "quiet" | "gone",
    Area
  >;
  let organizationId: string;
  const app = express().use(snakeCaseResponseBody).use("/api/v1/admin/areas", areaRoutes).use(errorHandler);
  let server: ReturnType<typeof app.listen>;

  async function get(url: string, status = 200): Promise<any> {
    const token = jwt.sign({ userId: randomUUID(), email: "it@x.dev", role: "admin" }, process.env.JWT_SECRET!);
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/admin/areas${url}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(status);
    const body: any = await res.json();
    return status === 200 ? body.data : body;
  }

  async function reports(area: { lat: number; lng: number } | null, status: number, n = 1, extra: object = {}) {
    for (let i = 0; i < n; i++) {
      await prisma.report.create({
        data: { title: `r${status}-${i}`, latitude: area?.lat, longitude: area?.lng, status, ...extra },
      });
    }
  }

  /** A campaign with one meeting point at each of `points`, on two days. */
  async function campaign(status: number, points: { lat: number; lng: number }[], extra: object = {}) {
    return prisma.campaign.create({
      data: {
        title: `c${status}`,
        status,
        organizationId,
        meetingPoints: {
          create: points.map((p) => ({ latitude: p.lat, longitude: p.lng, radiusKm: 1 })),
        },
        days: {
          create: ["2027-01-05", "2027-01-06"].map((d, sortOrder) => ({
            startAt: new Date(`${d}T01:00:00Z`),
            endAt: new Date(`${d}T03:00:00Z`),
            sortOrder,
          })),
        },
        ...extra,
      },
    });
  }

  /** `n` forecast cells of one risk, all at `area` (null: outside every area). */
  async function cells(version: string, area: Area | null, risk: number, n: number) {
    const { lat, lng } = area ?? OUTSIDE;
    await prisma.$executeRaw`
      INSERT INTO risk_cells (version, cell_key, center_lat, center_lng, risk, area_id)
      SELECT ${version}, concat_ws(':', 'it', ${area?.id ?? 0}::int, ${risk}::float8, i),
             ${lat}::float8, ${lng}::float8, ${risk}::float8, area_id_at(${lat}::float8, ${lng}::float8)
      FROM generate_series(1, ${n}::int) i`;
  }

  beforeAll(async () => {
    server = app.listen(0);
    // Other suites share the database; `areas` is left alone.
    await prisma.$executeRawUnsafe(
      `TRUNCATE outbox_events, reports, campaigns, organizations, risk_model_runs RESTART IDENTITY CASCADE`,
    );
    const all = await prisma.$queryRaw<Area[]>`
      SELECT id, name, ST_Y(ST_PointOnSurface(geom)) AS lat, ST_X(ST_PointOnSurface(geom)) AS lng
      FROM areas ORDER BY id`;
    // Plain-letter names, so any collation orders them alike; the tie pair differs by first letter.
    const tieA = all.find((x) => x.name.startsWith("Phường A"))!;
    const tieB = all.find((x) => x.name.startsWith("Phường B"))!;
    const [verify, medium, backlog, pending, quiet, gone] = all.filter(
      (x) => x !== tieA && x !== tieB && /^Phường [C-Z]/.test(x.name),
    );
    a = { verify, medium, backlog, pending, tieA, tieB, quiet, gone };

    organizationId = (
      await prisma.organization.create({
        data: {
          name: "Green Org",
          slug: `green-${randomUUID()}`,
          logoUrl: "https://example.com/l.png",
          status: 1,
          members: { create: { userId: randomUUID(), role: "OWNER", source: "INTERNAL" } },
        },
      })
    ).id;

    // Forecast. The outside cells keep the run's thresholds at HIGH (top 10 %) and MEDIUM (top 50 %).
    for (const version of [VERSION, OLD_VERSION]) {
      await prisma.riskModelRun.create({
        data: { version, gridSizeM: 250, cellCount: 1, isActive: version === VERSION },
      });
    }
    await prisma.$executeRaw`UPDATE risk_model_runs SET published_at = ${new Date(PUBLISHED)} WHERE version = ${VERSION}`;
    await cells(VERSION, verify, HIGH, 2); // exactly 20 % high
    await cells(VERSION, verify, LOW, 8);
    await cells(VERSION, medium, HIGH, 1); // exactly 50 % high or medium
    await cells(VERSION, medium, MEDIUM, 4);
    await cells(VERSION, medium, LOW, 5);
    await cells(VERSION, backlog, MEDIUM, 4); // 40 %: low
    await cells(VERSION, backlog, LOW, 6);
    await cells(VERSION, null, HIGH, 3);
    await cells(VERSION, null, MEDIUM, 17);
    await cells(OLD_VERSION, gone, HIGH, 1);

    // verify: 2 awaiting + 2 approved count; rejected, completed, held by a campaign and deleted do not.
    const done = await campaign(17, [verify]);
    await reports(verify, 12);
    await reports(verify, 9);
    await reports(verify, 21, 2);
    await reports(verify, 2);
    await reports(verify, 17);
    await reports(verify, 22);
    await reports(verify, 21, 1, { campaignId: done.id });
    await reports(verify, 21, 1, { deletedAt: new Date() });

    // backlog: 10 approved, oldest is b0; draft, completed and deleted campaigns are not upcoming.
    for (let i = 0; i < 10; i++) {
      await reports(backlog, 21, 1, {
        title: `b${i}`,
        severityLevel: 2,
        detailAddress: "Street",
        createdAt: new Date(Date.UTC(2026, 0, i + 1)),
      });
    }
    await campaign(4, [backlog]);
    await campaign(17, [backlog]);
    await campaign(27, [backlog], { deletedAt: new Date() });

    await campaign(7, [pending, pending]); // PENDING_COMPLETION, two points in one area: once
    await campaign(27, [tieA, tieB, OUTSIDE]); // once in each area, not in `outside`
    await reports(quiet, 17); // listed, with nothing to do
    await reports(quiet, 12); // one unhandled: ahead of the other areas of its risk level

    // gone: only deleted things and a cell of an inactive run.
    await reports(gone, 21, 1, { deletedAt: new Date() });
    await campaign(27, [gone], { deletedAt: new Date() });
    // Outside every area: one report without a position, one elsewhere; two campaigns.
    await reports(null, 12);
    await reports(OUTSIDE, 21);
    await campaign(1, [OUTSIDE]);
    // Its only point is deleted, so it has none.
    await campaign(9, [], {
      meetingPoints: { create: [{ latitude: gone.lat, longitude: gone.lng, radiusKm: 1, deletedAt: new Date() }] },
    });
  });

  afterAll(async () => {
    server.close();
    await prisma.riskModelRun.deleteMany({ where: { version: { in: [VERSION, OLD_VERSION] } } });
  });

  function row(area: Area, risk: string, awaiting: number, approved: number, upcoming: number, suggestion: string) {
    return {
      id: area.id,
      name: area.name,
      risk_level: risk,
      awaiting_moderation_count: awaiting,
      approved_report_count: approved,
      unhandled_count: awaiting + approved,
      upcoming_campaign_count: upcoming,
      suggestion,
    };
  }

  it("returns the listed areas in server order, the outside row and the forecast", async () => {
    const data = await get("");
    expect(data.forecast).toEqual({ version: VERSION, published_at: PUBLISHED });
    // Risk, then unhandled descending, then name. `gone` is absent.
    expect(data.items).toEqual([
      row(a.verify, "high", 2, 2, 0, "REQUEST_VERIFICATION"),
      row(a.medium, "medium", 0, 0, 0, "NO_ACTION"),
      row(a.backlog, "low", 0, 10, 0, "CLEAR_BACKLOG"),
      row(a.quiet, "none", 1, 0, 0, "NO_ACTION"),
      ...[
        row(a.pending, "none", 0, 0, 1, "TRACK_PROGRESS"),
        row(a.tieA, "none", 0, 0, 1, "TRACK_PROGRESS"),
        row(a.tieB, "none", 0, 0, 1, "TRACK_PROGRESS"),
      ].sort((x, y) => x.name.localeCompare(y.name, "vi")),
    ]);
    expect(data.outside).toEqual({
      awaiting_moderation_count: 1,
      approved_report_count: 1,
      unhandled_count: 2,
      upcoming_campaign_count: 2,
    });
  });

  it("adds up to the platform total", async () => {
    const data = await get("");
    const total = await prisma.report.count({
      where: { deletedAt: null, campaignId: null, status: { in: [12, 9, 21] } },
    });
    const sum = [...data.items, data.outside].reduce((n, r) => n + r.unhandled_count, 0);
    expect(sum).toBe(total);
  });

  it("gives a null date for an active run without published_at", async () => {
    await prisma.$executeRaw`UPDATE risk_model_runs SET published_at = NULL WHERE version = ${VERSION}`;
    try {
      expect((await get("")).forecast).toEqual({ version: VERSION, published_at: null });
    } finally {
      await prisma.$executeRaw`UPDATE risk_model_runs SET published_at = ${new Date(PUBLISHED)} WHERE version = ${VERSION}`;
    }
  });

  it("has no forecast and no risk without an active run", async () => {
    await prisma.riskModelRun.update({ where: { version: VERSION }, data: { isActive: false } });
    try {
      const data = await get("");
      expect(data.forecast).toBeNull();
      expect(data.items.map((r: any) => r.risk_level)).toEqual(data.items.map(() => "none"));
      // `medium` had only cells.
      expect(data.items.map((r: any) => r.id)).not.toContain(a.medium.id);
      expect(data.items).toHaveLength(6);
    } finally {
      await prisma.riskModelRun.update({ where: { version: VERSION }, data: { isActive: true } });
    }
  });

  it("pages unhandled reports, oldest first", async () => {
    const first = await get(`/${a.backlog.id}/reports?limit=3`);
    expect(first).toMatchObject({ total: 10, page: 1, limit: 3, total_pages: 4 });
    expect(first.items.map((r: any) => r.title)).toEqual(["b0", "b1", "b2"]);
    expect(first.items[0]).toEqual({
      id: expect.any(String),
      title: "b0",
      status: 21,
      severity_level: 2,
      detail_address: "Street",
      created_at: "2026-01-01T00:00:00.000Z",
    });
    expect(await get(`/${a.backlog.id}/reports?page=5&limit=3`)).toMatchObject({ items: [], total: 10 });
    expect(await get(`/${a.verify.id}/reports`)).toMatchObject({ total: 4, page: 1, limit: 20 });
  });

  it("pages upcoming campaigns", async () => {
    const data = await get(`/${a.pending.id}/campaigns`);
    expect(data).toMatchObject({ total: 1, page: 1, limit: 20, total_pages: 1 });
    expect(data.items).toEqual([
      {
        id: expect.any(String),
        title: "c7",
        status: 7,
        organization_name: "Green Org",
        first_day: expect.stringMatching(/^2027-01-05/),
        last_day: expect.stringMatching(/^2027-01-06/),
      },
    ]);
    expect(await get(`/${a.pending.id}/campaigns?page=2`)).toMatchObject({ items: [], total: 1 });
    expect(await get(`/${a.backlog.id}/campaigns`)).toMatchObject({ items: [], total: 0 });
  });

  it("refuses a bad page or limit", async () => {
    for (const list of ["reports", "campaigns"]) {
      for (const q of ["limit=0", "limit=101", "limit=abc", "page=0", "page=1.5"]) {
        expect(await get(`/${a.backlog.id}/${list}?${q}`, 400)).toMatchObject({ code: "VALIDATION_ERROR" });
      }
    }
  });

  it("answers 404 for an unknown area", async () => {
    for (const list of ["reports", "campaigns"]) {
      expect(await get(`/999999999/${list}`, 404)).toMatchObject({ code: "NOT_FOUND" });
    }
  });
});
