/**
 * UC01 – Xác minh khu vực dự báo, against a real Postgres + PostGIS: answers keyed by run and cell
 * (new and legacy bodies, one per person), prompts near a user (answered cells left out, requested
 * cells first), the admin roll-up, organization verification requests, and a report tied to the cell
 * whose prompt led to it.
 */
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "./setup/test-db";
import { riskSiteService } from "../modules/risk_site/risk-site.service";

const V = `it-${randomUUID().slice(0, 8)}`;
const ORIGIN = { lat: 10.7769, lng: 106.7009 };
const A = randomUUID();
const B = randomUUID();
const C = randomUUID();
const OWNER = randomUUID();
const MEMBER = randomUUID();

/** 20 cells along a line east of ORIGIN, 250 m apart; risk falls with distance, so the first 3 are "high". */
async function seedRun(): Promise<string[]> {
  await prisma.riskModelRun.create({ data: { version: V, gridSizeM: 250, cellCount: 20, isActive: true } });
  const lngStep = 250 / (111_320 * Math.cos((ORIGIN.lat * Math.PI) / 180));
  const lats = Array.from({ length: 20 }, () => ORIGIN.lat);
  const lngs = lats.map((_, i) => ORIGIN.lng + (i + 0.5) * lngStep);
  const risks = lats.map((_, i) => 1 - i / 20);
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO risk_cells (version, cell_key, center_lat, center_lng, risk)
    SELECT ${V}, grid_cell_key(t.lat, t.lng, 250), t.lat, t.lng, t.risk
    FROM unnest(${lats}::float8[], ${lngs}::float8[], ${risks}::float8[]) AS t(lat, lng, risk)`);
  const cells = await prisma.riskCell.findMany({ where: { version: V }, orderBy: { risk: "desc" } });
  return cells.map((c) => c.cellKey);
}

let keys: string[];
let orgId: string;

beforeAll(async () => {
  await prisma.riskModelRun.updateMany({ data: { isActive: false } });
  keys = await seedRun();
  const org = await prisma.organization.create({
    data: {
      name: `Org ${randomUUID()}`,
      slug: `org-${randomUUID()}`,
      logoUrl: "https://example.com/logo.png",
      status: 1,
      members: {
        create: [
          { userId: OWNER, role: "OWNER", source: "INTERNAL" },
          { userId: MEMBER, role: "MEMBER", source: "INTERNAL" },
        ],
      },
    },
  });
  orgId = org.id;
});

afterAll(async () => {
  await prisma.riskModelRun.delete({ where: { version: V } });
  await prisma.$disconnect();
});

describe("votes", () => {
  it("records one answer per person and cell; answering again changes it", async () => {
    await riskSiteService.vote({ userId: A, verdict: "no", cellKey: keys[0], observerLat: ORIGIN.lat, observerLng: ORIGIN.lng });
    const again = await riskSiteService.vote({ userId: A, verdict: "yes", cellKey: keys[0] });
    expect(again).toEqual({ cellKey: keys[0], version: V, verdict: "yes" });
    const rows = await prisma.riskSiteVote.findMany({ where: { userId: A, modelVersion: V } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ verdict: "yes", promptedTier: "high", observerLat: null, distanceM: null });
  });

  it("keeps the context: tier from the server, distance from the shared position", async () => {
    await riskSiteService.vote({ userId: B, verdict: "no", cellKey: keys[15], observerLat: ORIGIN.lat, observerLng: ORIGIN.lng });
    const row = await prisma.riskSiteVote.findFirstOrThrow({ where: { userId: B, cellKey: keys[15] } });
    expect(row.promptedTier).toBe("low");
    expect(row.distanceM).toBeGreaterThan(3500);
    expect(row.distanceM).toBeLessThan(4200);
  });

  it("accepts the legacy lat/lng body, mapped to the cell of the active run", async () => {
    const cell = await prisma.riskCell.findUniqueOrThrow({ where: { version_cellKey: { version: V, cellKey: keys[1] } } });
    const r = await riskSiteService.vote({ userId: C, verdict: "no", lat: cell.centerLat + 0.0001, lng: cell.centerLng, address: "x" });
    expect(r.cellKey).toBe(keys[1]);
  });

  it("refuses an unknown cell and a run that is not active", async () => {
    await expect(riskSiteService.vote({ userId: A, verdict: "no", cellKey: "250:1:1" })).rejects.toMatchObject({
      statusResponse: { status: 404 },
    });
    await expect(riskSiteService.vote({ userId: A, verdict: "no", cellKey: keys[0], version: "old" })).rejects.toMatchObject({
      statusResponse: { status: 409 },
    });
  });
});

describe("votes sent at once", () => {
  it("keeps one answer and never fails", async () => {
    const userId = randomUUID();
    await Promise.all(
      Array.from({ length: 5 }, () => riskSiteService.vote({ userId, verdict: "no", cellKey: keys[2] })),
    );
    expect(await prisma.riskSiteVote.count({ where: { userId, cellKey: keys[2] } })).toBe(1);
  });
});

describe("prompts near a user", () => {
  it("leaves out answered cells, nearest first, at most 5, never the score", async () => {
    const near = await riskSiteService.unansweredNear(A, ORIGIN.lat, ORIGIN.lng, 1000);
    expect(near.map((p) => p.cellKey)).not.toContain(keys[0]);
    expect(near.length).toBeGreaterThan(0);
    expect(near.length).toBeLessThanOrEqual(5);
    expect(near[0]).not.toHaveProperty("risk");
    expect(near[0]).not.toHaveProperty("tier");
  });

  it("asks requested cells first, whatever their tier", async () => {
    await riskSiteService.requestVerification({ userId: OWNER, organizationId: orgId, cellKey: keys[3] });
    const near = await riskSiteService.unansweredNear(randomUUID(), ORIGIN.lat, ORIGIN.lng, 1000);
    expect(near[0].cellKey).toBe(keys[3]);
  });
});

describe("verification requests", () => {
  it("needs CAMPAIGN_CREATE in the organization", async () => {
    await expect(
      riskSiteService.requestVerification({ userId: MEMBER, organizationId: orgId, cellKey: keys[4] }),
    ).rejects.toMatchObject({ statusResponse: { code: "ORG_PERMISSION_DENIED" } });
  });

  it("asking again returns the same request; it closes once the cell is settled", async () => {
    const first = await riskSiteService.requestVerification({ userId: OWNER, organizationId: orgId, cellKey: keys[5] });
    const second = await riskSiteService.requestVerification({ userId: OWNER, organizationId: orgId, cellKey: keys[5] });
    expect(second.id).toBe(first.id);
    expect(first).toMatchObject({ open: true, status: "unconfirmed" });

    // A double click sends the same request at once.
    const atOnce = await Promise.all(
      Array.from({ length: 5 }, () =>
        riskSiteService.requestVerification({ userId: OWNER, organizationId: orgId, cellKey: keys[4] }),
      ),
    );
    expect(new Set(atOnce.map((r) => r.id)).size).toBe(1);

    await riskSiteService.vote({ userId: A, verdict: "yes", cellKey: keys[5] });
    const { items } = await riskSiteService.listVerificationRequests({ userId: MEMBER, organizationId: orgId });
    expect(items.find((i) => i.cellKey === keys[5])).toMatchObject({ yesCount: 1, status: "has_trash", open: false });
  });
});

describe("admin roll-up", () => {
  it("one 'none' alone leaves the cell unconfirmed", async () => {
    const page = await riskSiteService.listForAdmin({ page: 1, limit: 100 });
    const row = page.items.find((i) => i.version === V && i.cellKey === keys[1]);
    expect(row).toMatchObject({ yesCount: 0, noCount: 1, status: "unconfirmed", promptedTier: "high" });
    expect(typeof row?.risk).toBe("number");
  });
});

describe("report from a prompt", () => {
  it("links the report to the cell; a cell outside the run is ignored", async () => {
    const [ok, bad] = await Promise.all(
      [0, 1].map(() => prisma.report.create({ data: { userId: A, title: "t", latitude: ORIGIN.lat, longitude: ORIGIN.lng } })),
    );
    await prisma.$transaction(async (tx) => {
      await riskSiteService.linkReport(tx, { reportId: ok.id, userId: A, cellKey: keys[0], version: V });
      await riskSiteService.linkReport(tx, { reportId: bad.id, userId: A, cellKey: "250:9:9", version: V });
    });
    expect(await prisma.riskCellReport.findMany({ where: { reportId: { in: [ok.id, bad.id] } } })).toEqual([
      expect.objectContaining({ reportId: ok.id, cellKey: keys[0], version: V }),
    ]);
  });
});
