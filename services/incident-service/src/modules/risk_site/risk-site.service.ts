import { Prisma } from "@prisma/client";
import { OrgPermission, hasOrgPermission } from "@da2/constants";
import prisma from "../../config/prisma.client";
import { HttpError, HTTP_STATUS } from "../../constants/http-status";
import { areaRepository } from "../area/area.repository";
import { haversineKm } from "../campaign/campaign-submit-validation";
import { organizationMemberRepository } from "../organization/organization_member.repository";
import { activeRiskThresholds, riskTier, runRiskThresholds, type RiskThresholds, type RiskTier } from "../risk_cell/risk-tier";
import { pickOfTiers, pickPrompts, type PromptCandidate } from "./risk-prompt";
import { resolveCellVerdict, type CellAnswer, type CellVerdictStatus, type RiskVerdict } from "./risk-cell-verdict";

export type { RiskVerdict } from "./risk-cell-verdict";

type Db = Prisma.TransactionClient | typeof prisma;

/** A cell to ask a user about (feed `risk_prompt`, GET /risk-sites/near). Never carries the score. */
export interface RiskPrompt {
  cellKey: string;
  version: string;
  latitude: number;
  longitude: number;
  distanceM: number;
  /** Only when the caller chose levels: a sampled cell must look like any other. */
  tier?: RiskTier;
}

const NO_ACTIVE_RUN = HTTP_STATUS.CONFLICT.withMessage("No active risk model run");
const CELL_NOT_FOUND = HTTP_STATUS.NOT_FOUND.withMessage("Risk cell not found in the active run");

async function requireActive(): Promise<RiskThresholds & { gridSizeM: number }> {
  const t = await activeRiskThresholds();
  if (!t) throw new HttpError(NO_ACTIVE_RUN);
  const run = await prisma.riskModelRun.findUniqueOrThrow({ where: { version: t.version }, select: { gridSizeM: true } });
  return { ...t, gridSizeM: run.gridSizeM };
}

/** A forecast effectiveness figure resting on fewer records than this gets no share. */
const MIN_RECORDS = 30;
const TIERS: readonly RiskTier[] = ["high", "medium", "low"];
const shareOf = (count: number, records: number) => (records < MIN_RECORDS ? null : count / records);

/** Records per level, with each level's share of their total. */
function levelShares(rows: readonly { tier: string; count: number }[]) {
  const counts = TIERS.map((level) => ({ level, count: rows.find((r) => r.tier === level)?.count ?? 0 }));
  const total = counts.reduce((sum, c) => sum + c.count, 0);
  return { recordCount: total, levels: counts.map((c) => ({ ...c, share: shareOf(c.count, total) })) };
}

const cellId = (version: string | null, cellKey: string) => `${version ?? ""}|${cellKey}`;

/** Answers of these cells, keyed by `cellId`. */
async function answersOf(db: Db, cells: readonly { version: string; cellKey: string }[]): Promise<Map<string, CellAnswer[]>> {
  const out = new Map<string, CellAnswer[]>();
  if (cells.length === 0) return out;
  const rows = await db.riskSiteVote.findMany({
    where: { OR: cells.map((c) => ({ modelVersion: c.version, cellKey: c.cellKey })) },
    select: { modelVersion: true, cellKey: true, verdict: true, observedAt: true, distanceM: true },
  });
  for (const r of rows) {
    const id = cellId(r.modelVersion, r.cellKey);
    out.set(id, [...(out.get(id) ?? []), { verdict: r.verdict as RiskVerdict, observedAt: r.observedAt, distanceM: r.distanceM }]);
  }
  return out;
}

/** A verification request stays open until the cell has a verdict or a report from the forecast. */
const isOpen = (status: CellVerdictStatus, reportCount: number) => status === "unconfirmed" && reportCount === 0;

/**
 * Cells of an area in run `t` scoring at least `minRisk`, with what is known about each. `unanswered`
 * ones are still left to verify; a report without a verdict counts as with trash.
 */
async function areaCells(areaId: number, t: RiskThresholds, minRisk: number, db: Db = prisma) {
  const cells = await db.riskCell.findMany({
    where: { version: t.version, areaId, risk: { gte: minRisk } },
    select: { cellKey: true, centerLat: true, centerLng: true, risk: true, _count: { select: { reports: true } } },
    orderBy: { cellKey: "asc" },
  });
  const answers = await answersOf(db, cells.map((c) => ({ version: t.version, cellKey: c.cellKey })));
  return cells.map((c) => {
    const verdict = resolveCellVerdict(answers.get(cellId(t.version, c.cellKey)) ?? []);
    const status = isOpen(verdict, c._count.reports)
      ? ("unanswered" as const)
      : verdict === "unconfirmed"
        ? ("has_trash" as const)
        : verdict;
    return { cellKey: c.cellKey, latitude: c.centerLat, longitude: c.centerLng, tier: riskTier(c.risk, t), status };
  });
}

export const riskSiteService = {
  /**
   * Cells within `radiusM` of the user they have not answered in the active run, picked by
   * `pickPrompts` (requested cells, high cells, a sample of medium/low cells), nearest first. With
   * `tiers`, the nearest cells of those levels instead.
   */
  async unansweredNear(userId: string, lat: number, lng: number, radiusM: number, tiers?: readonly RiskTier[]): Promise<RiskPrompt[]> {
    const t = await activeRiskThresholds();
    if (!t) return [];
    // Bounding box first (cheap on plain columns), then the exact distance.
    const dLat = radiusM / 111_320;
    const dLng = radiusM / (111_320 * Math.cos((lat * Math.PI) / 180));
    const rows = await prisma.$queryRaw<
      { cell_key: string; center_lat: number; center_lng: number; risk: number; distance_m: number; has_request: boolean; report_count: number }[]
    >(Prisma.sql`
      SELECT c.cell_key, c.center_lat, c.center_lng, c.risk,
             ST_Distance(ST_SetSRID(ST_MakePoint(c.center_lng, c.center_lat), 4326)::geography,
                         ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography) AS distance_m,
             (EXISTS (SELECT 1 FROM risk_cell_verification_requests q
                      WHERE q.version = c.version AND q.cell_key = c.cell_key)
              OR EXISTS (SELECT 1 FROM area_verification_invitations i
                         WHERE i.version = c.version AND c.cell_key = ANY(i.cell_keys))) AS has_request,
             (SELECT count(*)::int FROM risk_cell_reports p
              WHERE p.version = c.version AND p.cell_key = c.cell_key) AS report_count
      FROM risk_cells c
      WHERE c.version = ${t.version}
        AND c.center_lat BETWEEN ${lat - dLat} AND ${lat + dLat}
        AND c.center_lng BETWEEN ${lng - dLng} AND ${lng + dLng}
        AND ST_DWithin(ST_SetSRID(ST_MakePoint(c.center_lng, c.center_lat), 4326)::geography,
                       ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography, ${radiusM})
        AND NOT EXISTS (SELECT 1 FROM risk_site_votes v
                        WHERE v.model_version = c.version AND v.cell_key = c.cell_key AND v.user_id = ${userId}::uuid)`);
    if (rows.length === 0) return [];

    const askedFor = rows.filter((r) => r.has_request && r.report_count === 0);
    const answers = await answersOf(prisma, askedFor.map((r) => ({ version: t.version, cellKey: r.cell_key })));
    const candidates: PromptCandidate[] = rows.map((r) => ({
      cellKey: r.cell_key,
      tier: riskTier(r.risk, t),
      distanceM: Number(r.distance_m),
      requested:
        r.has_request && isOpen(resolveCellVerdict(answers.get(cellId(t.version, r.cell_key)) ?? []), r.report_count),
    }));
    const byKey = new Map(rows.map((r) => [r.cell_key, r]));
    const picked = tiers ? pickOfTiers(candidates, tiers) : pickPrompts(candidates, userId, t.version);
    return picked.map((c) => {
      const r = byKey.get(c.cellKey)!;
      return { cellKey: c.cellKey, version: t.version, latitude: r.center_lat, longitude: r.center_lng, distanceM: Math.round(c.distanceM), ...(tiers && { tier: c.tier }) };
    });
  },

  /** The High cells of an area in run `t`, counted once each by status. `openKeys` are the unanswered ones. */
  async areaSpots(areaId: number, t: RiskThresholds, db: Db = prisma) {
    const cells = await areaCells(areaId, t, t.high, db);
    const count = (status: string) => cells.filter((c) => c.status === status).length;
    return {
      openKeys: cells.filter((c) => c.status === "unanswered").map((c) => c.cellKey),
      hasTrash: count("has_trash"),
      noTrash: count("no_trash"),
      disputed: count("disputed"),
    };
  },

  /** High and medium cells of an area in the active run, with their status. Admin only. */
  async areaMap(areaId: number) {
    const t = await activeRiskThresholds();
    if (!t) return { version: null, gridSizeM: null, items: [] };
    const run = await prisma.riskModelRun.findUniqueOrThrow({ where: { version: t.version }, select: { gridSizeM: true } });
    return { version: t.version, gridSizeM: run.gridSizeM, items: await areaCells(areaId, t, t.medium) };
  },

  /** Cells of these levels in the active run for the map, with the caller's own answer when signed in. */
  async mapCells(userId: string | null, tiers: readonly RiskTier[] = ["high"]) {
    const t = await activeRiskThresholds();
    if (!t) return { version: null, gridSizeM: null, items: [] };
    const run = await prisma.riskModelRun.findUniqueOrThrow({ where: { version: t.version }, select: { gridSizeM: true } });
    const from = tiers.includes("low") ? 0 : tiers.includes("medium") ? t.medium : t.high;
    const cells = await prisma.riskCell.findMany({
      where: { version: t.version, risk: { gte: from } },
      select: { cellKey: true, centerLat: true, centerLng: true, risk: true },
    });
    const mine = userId
      ? await prisma.riskSiteVote.findMany({ where: { userId, modelVersion: t.version }, select: { cellKey: true, verdict: true } })
      : [];
    const myVerdict = new Map(mine.map((v) => [v.cellKey, v.verdict as RiskVerdict]));
    return {
      version: t.version,
      gridSizeM: run.gridSizeM,
      items: cells
        .map((c) => ({
          cellKey: c.cellKey,
          latitude: c.centerLat,
          longitude: c.centerLng,
          tier: riskTier(c.risk, t),
          myVerdict: myVerdict.get(c.cellKey) ?? null,
        }))
        .filter((c) => tiers.includes(c.tier)),
    };
  },

  /**
   * Records (or changes) one user's answer for one cell of the active run. The cell comes from
   * `cellKey`, or from `lat`/`lng` for clients that still send a position. The tier is the server's.
   */
  async vote(input: {
    userId: string;
    verdict: RiskVerdict;
    cellKey?: string;
    version?: string;
    lat?: number;
    lng?: number;
    address?: string;
    observerLat?: number;
    observerLng?: number;
  }) {
    const run = await requireActive();
    if (input.version && input.version !== run.version) {
      throw new HttpError(HTTP_STATUS.CONFLICT.withMessage("This risk model run is no longer active"));
    }
    const [cell] = await prisma.$queryRaw<{ cell_key: string; center_lat: number; center_lng: number; risk: number }[]>(
      input.cellKey
        ? Prisma.sql`SELECT cell_key, center_lat, center_lng, risk FROM risk_cells
                     WHERE version = ${run.version} AND cell_key = ${input.cellKey}`
        : Prisma.sql`SELECT cell_key, center_lat, center_lng, risk FROM risk_cells
                     WHERE version = ${run.version}
                       AND cell_key = grid_cell_key(${input.lat}::float8, ${input.lng}::float8, ${run.gridSizeM}::int)`,
    );
    if (!cell) throw new HttpError(CELL_NOT_FOUND);

    const observer =
      input.observerLat != null && input.observerLng != null
        ? { latitude: input.observerLat, longitude: input.observerLng }
        : null;
    const context = {
      verdict: input.verdict,
      observedAt: new Date(),
      observerLat: observer?.latitude ?? null,
      observerLng: observer?.longitude ?? null,
      distanceM: observer
        ? Math.round(haversineKm(observer, { latitude: cell.center_lat, longitude: cell.center_lng }) * 1000)
        : null,
      ...(input.address !== undefined && { address: input.address }),
    };
    const row = await prisma.riskSiteVote.upsert({
      where: { modelVersion_cellKey_userId: { modelVersion: run.version, cellKey: cell.cell_key, userId: input.userId } },
      create: {
        ...context,
        cellKey: cell.cell_key,
        modelVersion: run.version,
        promptedTier: riskTier(cell.risk, run),
        latitude: cell.center_lat,
        longitude: cell.center_lng,
        userId: input.userId,
      },
      update: context,
    });
    return { cellKey: row.cellKey, version: row.modelVersion, verdict: row.verdict as RiskVerdict };
  },

  /**
   * Ties a report to the cell whose prompt led to it, inside the report's transaction. A cell that is
   * not in that run is ignored: the report itself must never fail because of the forecast.
   */
  async linkReport(tx: Prisma.TransactionClient, input: { reportId: string; userId: string; cellKey: string; version: string }) {
    const cell = await tx.riskCell.findUnique({
      where: { version_cellKey: { version: input.version, cellKey: input.cellKey } },
      select: { cellKey: true },
    });
    if (!cell) return;
    await tx.riskCellReport.create({ data: input });
  },

  /** Per (run, cell): distinct people who said "trash" / "none", the resulting status and linked reports. */
  async listForAdmin(input: { page: number; limit: number; areaId?: number }) {
    const offset = (input.page - 1) * input.limit;
    // By the place shown, not risk_cells.area_id: answers from before the runs have no cell to join.
    const inArea =
      input.areaId === undefined
        ? Prisma.empty
        : Prisma.sql`HAVING area_id_at(min(v.latitude), min(v.longitude)) = ${input.areaId}::int`;
    const rows = await prisma.$queryRaw<
      {
        model_version: string | null;
        cell_key: string;
        address: string | null;
        latitude: number;
        longitude: number;
        risk: number | null;
        prompted_tier: string | null;
        yes_count: number;
        no_count: number;
        report_count: number;
        last_voted_at: Date;
        answers: { verdict: RiskVerdict; observedAt: string; distanceM: number | null }[];
      }[]
    >(Prisma.sql`
      SELECT v.model_version, v.cell_key,
             (array_agg(v.address ORDER BY v.updated_at DESC) FILTER (WHERE v.address IS NOT NULL))[1] AS address,
             min(v.latitude) AS latitude, min(v.longitude) AS longitude,
             min(c.risk) AS risk,
             max(v.prompted_tier) AS prompted_tier,
             (count(*) FILTER (WHERE v.verdict = 'yes'))::int AS yes_count,
             (count(*) FILTER (WHERE v.verdict = 'no'))::int  AS no_count,
             (SELECT count(*)::int FROM risk_cell_reports p
              WHERE p.version = v.model_version AND p.cell_key = v.cell_key) AS report_count,
             max(v.updated_at) AS last_voted_at,
             json_agg(json_build_object('verdict', v.verdict, 'observedAt', v.observed_at, 'distanceM', v.distance_m)) AS answers
      FROM risk_site_votes v
      LEFT JOIN risk_cells c ON c.version = v.model_version AND c.cell_key = v.cell_key
      GROUP BY v.model_version, v.cell_key
      ${inArea}
      ORDER BY count(*) DESC, max(v.updated_at) DESC
      LIMIT ${input.limit} OFFSET ${offset}
    `);
    const [{ total }] = await prisma.$queryRaw<{ total: number }[]>(
      Prisma.sql`SELECT count(*)::int AS total FROM (SELECT 1 FROM risk_site_votes v GROUP BY v.model_version, v.cell_key ${inArea}) g`,
    );
    const areas = await areaRepository.areasAt(rows);
    return {
      items: rows.map((r, i) => ({
        version: r.model_version,
        cellKey: r.cell_key,
        address: r.address,
        latitude: r.latitude,
        longitude: r.longitude,
        risk: r.risk,
        promptedTier: r.prompted_tier,
        yesCount: r.yes_count,
        noCount: r.no_count,
        reportCount: r.report_count,
        status: resolveCellVerdict(
          r.answers.map((a) => ({ verdict: a.verdict, observedAt: new Date(a.observedAt), distanceM: a.distanceM })),
        ),
        lastVotedAt: r.last_voted_at,
        area: areas[i],
      })),
      total,
      page: input.page,
      limit: input.limit,
      totalPages: Math.ceil(total / input.limit),
    };
  },

  /**
   * How a published run (`version`, else the active one, else the newest) compares with what happened:
   * verified reports of its period per level (those its own prompts led to left out), all its cells
   * per level as the baseline, and the on-site answers per level.
   */
  async effectiveness(version?: string) {
    const published = await prisma.riskModelRun.findMany({
      where: { publishedAt: { not: null } },
      orderBy: { publishedAt: "desc" },
      select: { version: true, publishedAt: true, isActive: true, gridSizeM: true },
    });
    const runs = published.map((r, i) => ({
      version: r.version,
      publishedAt: r.publishedAt!,
      publishedUntil: published[i - 1]?.publishedAt ?? null,
      isActive: r.isActive,
    }));
    const run = version
      ? published.find((r) => r.version === version)
      : (published.find((r) => r.isActive) ?? published[0]);
    if (!run) {
      if (version) throw new HttpError(HTTP_STATUS.NOT_FOUND.withMessage("Published risk model run not found"));
      return { runs, version: null, minRecords: MIN_RECORDS, reports: null, spots: null, answers: null };
    }
    const next = published[published.indexOf(run) - 1];
    const t = await runRiskThresholds(run.version);
    const tier = Prisma.sql`CASE WHEN c.risk >= ${t.high} THEN 'high' WHEN c.risk >= ${t.medium} THEN 'medium' ELSE 'low' END`;

    const [reports, spots, answers] = await Promise.all([
      prisma.$queryRaw<{ tier: string; count: number }[]>(Prisma.sql`
        SELECT ${tier} AS tier, count(*)::int AS count
        FROM reports r
        JOIN risk_cells c ON c.version = ${run.version}
                         AND c.cell_key = grid_cell_key(r.latitude, r.longitude, ${run.gridSizeM}::int)
        WHERE r.is_verify AND r.deleted_at IS NULL AND r.status <> 2
          AND r.created_at >= (SELECT published_at FROM risk_model_runs WHERE version = ${run.version})
          ${next ? Prisma.sql`AND r.created_at < (SELECT published_at FROM risk_model_runs WHERE version = ${next.version})` : Prisma.empty}
          AND NOT EXISTS (SELECT 1 FROM risk_cell_reports p WHERE p.report_id = r.id AND p.version = c.version)
        GROUP BY 1`),
      prisma.$queryRaw<{ tier: string; count: number }[]>(Prisma.sql`
        SELECT ${tier} AS tier, count(*)::int AS count FROM risk_cells c WHERE c.version = ${run.version} GROUP BY 1`),
      prisma.$queryRaw<{ tier: string; count: number; trash: number }[]>(Prisma.sql`
        SELECT prompted_tier AS tier, count(*)::int AS count, (count(*) FILTER (WHERE verdict = 'yes'))::int AS trash
        FROM risk_site_votes WHERE model_version = ${run.version} GROUP BY 1`),
    ]);
    return {
      runs,
      version: run.version,
      minRecords: MIN_RECORDS,
      reports: levelShares(reports),
      spots: levelShares(spots),
      answers: TIERS.map((level) => {
        const row = answers.find((a) => a.tier === level);
        const recordCount = row?.count ?? 0;
        const trashCount = row?.trash ?? 0;
        return { level, recordCount, trashCount, share: shareOf(trashCount, recordCount) };
      }),
    };
  },

  /** UC02 "Đề nghị xác minh": an organization asks people near a cell of the active run to check it. */
  async requestVerification(input: { userId: string; organizationId: string; cellKey: string }) {
    const role = await organizationMemberRepository.findActiveRole(input.organizationId, input.userId);
    if (!hasOrgPermission(role, OrgPermission.CAMPAIGN_CREATE)) throw new HttpError(HTTP_STATUS.ORG_PERMISSION_DENIED);
    const run = await requireActive();
    const cell = await prisma.riskCell.findUnique({
      where: { version_cellKey: { version: run.version, cellKey: input.cellKey } },
      select: { cellKey: true },
    });
    if (!cell) throw new HttpError(CELL_NOT_FOUND);
    // One request per organization and cell: asking again returns the existing one.
    // ON CONFLICT DO NOTHING, not upsert: two requests at once would both insert and one would fail.
    await prisma.riskCellVerificationRequest.createMany({
      data: { version: run.version, cellKey: input.cellKey, organizationId: input.organizationId, requestedBy: input.userId },
      skipDuplicates: true,
    });
    const [item] = await verificationRequestsOf({ organizationId: input.organizationId, version: run.version, cellKey: input.cellKey });
    return item;
  },

  /** An organization's requests in the active run, with what people found since. Members only. */
  async listVerificationRequests(input: { userId: string; organizationId: string }) {
    const role = await organizationMemberRepository.findActiveRole(input.organizationId, input.userId);
    if (!role) throw new HttpError(HTTP_STATUS.ORG_PERMISSION_DENIED);
    const t = await activeRiskThresholds();
    if (!t) return { items: [] };
    return { items: await verificationRequestsOf({ organizationId: input.organizationId, version: t.version }) };
  },
};

async function verificationRequestsOf(where: { organizationId: string; version: string; cellKey?: string }) {
  const requests = await prisma.riskCellVerificationRequest.findMany({
    where,
    orderBy: { createdAt: "desc" },
    include: { cell: { select: { centerLat: true, centerLng: true, _count: { select: { reports: true } } } } },
  });
  const answers = await answersOf(prisma, requests);
  return requests.map((q) => {
    const a = answers.get(cellId(q.version, q.cellKey)) ?? [];
    const status = resolveCellVerdict(a);
    return {
      id: q.id,
      version: q.version,
      cellKey: q.cellKey,
      organizationId: q.organizationId,
      requestedBy: q.requestedBy,
      createdAt: q.createdAt,
      latitude: q.cell.centerLat,
      longitude: q.cell.centerLng,
      yesCount: a.filter((x) => x.verdict === "yes").length,
      noCount: a.filter((x) => x.verdict === "no").length,
      reportCount: q.cell._count.reports,
      status,
      open: isOpen(status, q.cell._count.reports),
    };
  });
}
