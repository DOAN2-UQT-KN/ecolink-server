import { CAMPAIGN_OPEN_STATUSES, OWNER_ROLES } from "@da2/constants";
import { Prisma } from "@prisma/client";
import prisma from "../../config/prisma.client";
import { ReportStatus } from "../../constants/status.enum";
import { organizationIdsNearArea } from "../organization/nearby-organizations";
import type { RiskThresholds } from "../risk_cell/risk-tier";

type Tx = Prisma.TransactionClient;

/** Who counts as living near an area, from its edge. */
const NEARBY_M = 5000;

/** Reports waiting for a moderator. */
const AWAITING_STATUSES = [ReportStatus._STATUS_PENDING, ReportStatus._STATUS_INREVIEW];

const unhandledIn = (areaId: number, statuses = [...AWAITING_STATUSES, ReportStatus._STATUS_TODO]) => Prisma.sql`
  deleted_at IS NULL AND campaign_id IS NULL
  AND status IN (${Prisma.join(statuses)})
  AND area_id_at(latitude, longitude) = ${areaId}::int`;

const upcomingIn = (areaId: number) => Prisma.sql`
  c.deleted_at IS NULL AND c.status IN (${Prisma.join([...CAMPAIGN_OPEN_STATUSES])})
  AND EXISTS (SELECT 1 FROM campaign_meeting_points m
              WHERE m.campaign_id = c.id AND m.deleted_at IS NULL
                AND area_id_at(m.latitude, m.longitude) = ${areaId}::int)`;

/** A period, `from` included and `to` excluded. */
interface Period {
  from: Date;
  to: Date;
}

// Columns hold UTC without a zone. Bounds are converted to match, or the session's time zone would shift them.
const within = (column: Prisma.Sql, { from, to }: Period) => Prisma.sql`
  ${column} >= ${from}::timestamptz AT TIME ZONE 'UTC' AND ${column} < ${to}::timestamptz AT TIME ZONE 'UTC'`;

/** "YYYY-MM" in Vietnam (UTC+7 all year) of a UTC column. */
const vietnamMonth = (column: Prisma.Sql) => Prisma.sql`to_char(${column} + interval '7 hours', 'YYYY-MM')`;

/** One row per campaign shift that cleaned cells of the area, judged by those cells only. */
const cleanupsIn = (areaId: number, period: Period) => Prisma.sql`
  SELECT k.campaign_id, c.title, k.shift_id, max(k.cleaned_at) AS cleaned_at,
         bool_and(k.outcome = 'cleaned') AS all_cleaned, sum(k.report_count)::int AS report_count
  FROM grid_cell_cleanups k
  JOIN grid_cells g ON g.cell_key = k.cell_key
  JOIN campaigns c ON c.id = k.campaign_id AND c.deleted_at IS NULL
  WHERE ${within(Prisma.sql`k.cleaned_at`, period)}
    AND area_id_at(g.center_lat, g.center_lng) = ${areaId}::int
  GROUP BY k.campaign_id, c.title, k.shift_id`;

/** Database reads of the admin area dashboard. In every row, `area_id` null = outside all areas. */
export const areaRepository = {
  areas() {
    return prisma.area.findMany({ select: { id: true, name: true } });
  },

  area(id: number) {
    return prisma.area.findUnique({ where: { id }, select: { id: true } });
  },

  /** Locks the area until `tx` ends, so sends about one area run one after the other. */
  async lockArea(tx: Tx, id: number) {
    const [row] = await tx.$queryRaw<{ name: string }[]>`SELECT name FROM areas WHERE id = ${id}::int FOR UPDATE`;
    return row as { name: string } | undefined;
  },

  /** Active organizations that may be asked to support the area, with their owners in `members`. */
  async organizationsNear(areaId: number, tx: Tx = prisma) {
    const owners = { deletedAt: null, role: { in: [...OWNER_ROLES] } };
    const ids = await organizationIdsNearArea(tx, areaId);
    return tx.organization.findMany({
      // The database refuses an ownerless organization; a row that slipped past it is still not asked.
      where: { id: { in: ids }, members: { some: owners } },
      select: { id: true, name: true, logoUrl: true, slug: true, members: { where: owners, select: { userId: true } } },
    });
  },

  /** Support requests to these organizations, about any area, made after `since`. */
  supportRequestsSince(organizationIds: string[], since: Date, tx: Tx = prisma) {
    return tx.areaSupportRequest.findMany({
      where: { organizationId: { in: organizationIds }, createdAt: { gt: since } },
      select: { organizationId: true, areaId: true, createdAt: true },
    });
  },

  /** An area's support requests, newest first. */
  supportRequestsOf(areaId: number, take: number, skip: number) {
    return prisma.areaSupportRequest.findMany({
      where: { areaId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      include: { organization: { select: { name: true } } },
      take,
      skip,
    });
  },

  /** Approved reports of an area that no campaign holds. */
  async approvedReportCount(tx: Tx, areaId: number) {
    const [{ total }] = await tx.$queryRaw<{ total: number }[]>`
      SELECT count(*)::int AS total FROM reports WHERE ${unhandledIn(areaId, [ReportStatus._STATUS_TODO])}`;
    return total;
  },

  /** The area's newest verification invitation; with `notifiedSince`, only one that reached someone after it. */
  lastInvitationOf(areaId: number, notifiedSince?: Date, db: Prisma.TransactionClient = prisma) {
    return db.areaVerificationInvitation.findFirst({
      where: { areaId, ...(notifiedSince && { notifiedCount: { gt: 0 }, createdAt: { gt: notifiedSince } }) },
      orderBy: { createdAt: "desc" },
    });
  },

  /** Everything within 5 km of the area's edge, as closed outer rings of [lng, lat]. */
  async nearbyRings(areaId: number) {
    const rows = await prisma.$queryRaw<{ ring: [number, number][] }[]>`
      SELECT ST_AsGeoJSON(ST_ExteriorRing(d.geom), 6)::json -> 'coordinates' AS ring
      FROM areas a CROSS JOIN LATERAL ST_Dump(ST_Buffer(a.geom::geography, ${NEARBY_M}::float8, 'quad_segs=32')::geometry) d
      WHERE a.id = ${areaId}::int`;
    return rows.map((r) => r.ring);
  },

  /** People who reported trash within 5 km of the area; rejected and deleted reports do not count. */
  async reportersNear(areaId: number) {
    const rows = await prisma.$queryRaw<{ user_id: string }[]>`
      SELECT DISTINCT r.user_id
      FROM reports r JOIN areas a ON a.id = ${areaId}::int
      WHERE r.deleted_at IS NULL AND r.status IS DISTINCT FROM ${ReportStatus._STATUS_INACTIVE}
        AND r.user_id IS NOT NULL
        AND ST_DWithin(r.location, a.geom::geography, ${NEARBY_M}::float8)`;
    return rows.map((r) => r.user_id);
  },

  /**
   * Marks these residents as notified at `now` and returns them, without those already notified
   * after `since`. One order for every send, so two that share residents cannot deadlock.
   */
  async claimResidents(tx: Tx, userIds: string[], now: Date, since: Date) {
    const rows = await tx.$queryRaw<{ user_id: string }[]>`
      INSERT INTO resident_verify_notices AS n (user_id, notified_at)
      SELECT DISTINCT u, ${now}::timestamptz AT TIME ZONE 'UTC' FROM unnest(${userIds}::uuid[]) u ORDER BY u
      ON CONFLICT (user_id) DO UPDATE SET notified_at = EXCLUDED.notified_at
        WHERE n.notified_at <= ${since}::timestamptz AT TIME ZONE 'UTC'
      RETURNING n.user_id`;
    return rows.map((r) => r.user_id);
  },

  async unhandledReportsOf(areaId: number, limit: number, offset: number) {
    const [[{ total }], items] = await Promise.all([
      prisma.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total FROM reports WHERE ${unhandledIn(areaId)}`,
      prisma.$queryRaw<
        {
          id: string;
          title: string | null;
          status: number;
          severityLevel: number | null;
          detailAddress: string | null;
          createdAt: Date;
        }[]
      >`
        SELECT id, title, status, severity_level AS "severityLevel", detail_address AS "detailAddress",
               created_at AS "createdAt"
        FROM reports WHERE ${unhandledIn(areaId)}
        ORDER BY created_at, id LIMIT ${limit} OFFSET ${offset}`,
    ]);
    return { total, items };
  },

  async upcomingCampaignsOf(areaId: number, limit: number, offset: number) {
    const [[{ total }], items] = await Promise.all([
      prisma.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total FROM campaigns c WHERE ${upcomingIn(areaId)}`,
      prisma.$queryRaw<
        {
          id: string;
          title: string;
          status: number;
          organizationName: string;
          firstDay: Date | null;
          lastDay: Date | null;
        }[]
      >`
        SELECT c.id, c.title, c.status, o.name AS "organizationName",
               min(d.start_at) AS "firstDay", max(d.start_at) AS "lastDay"
        FROM campaigns c
        JOIN organizations o ON o.id = c.organization_id
        LEFT JOIN campaign_days d ON d.campaign_id = c.id
        WHERE ${upcomingIn(areaId)}
        GROUP BY c.id, o.name
        ORDER BY min(d.start_at), c.id LIMIT ${limit} OFFSET ${offset}`,
    ]);
    return { total, items };
  },

  /** Verified reports of an area per Vietnam month; months without any are left out. */
  verifiedReportsByMonth(areaId: number, period: Period) {
    return prisma.$queryRaw<{ month: string; total: number }[]>`
      SELECT ${vietnamMonth(Prisma.sql`created_at`)} AS month, count(*)::int AS total
      FROM reports
      WHERE is_verify AND deleted_at IS NULL AND status IS DISTINCT FROM ${ReportStatus._STATUS_INACTIVE}
        AND ${within(Prisma.sql`created_at`, period)}
        AND area_id_at(latitude, longitude) = ${areaId}::int
      GROUP BY 1`;
  },

  /** Cleanups of an area per Vietnam month, counting the same units as `cleanupsOf`. */
  cleanupsByMonth(areaId: number, period: Period) {
    return prisma.$queryRaw<{ month: string; total: number }[]>`
      SELECT ${vietnamMonth(Prisma.sql`s.cleaned_at`)} AS month, count(*)::int AS total
      FROM (${cleanupsIn(areaId, period)}) s
      GROUP BY 1`;
  },

  /** Cleanups of an area, newest first. */
  cleanupsOf(areaId: number, period: Period, take: number, skip: number) {
    return prisma.$queryRaw<
      {
        campaignId: string;
        campaignTitle: string;
        shiftId: string;
        cleanedAt: Date;
        outcome: "cleaned" | "partial";
        reportCount: number;
      }[]
    >`
      SELECT s.campaign_id AS "campaignId", s.title AS "campaignTitle", s.shift_id AS "shiftId",
             s.cleaned_at AS "cleanedAt", CASE WHEN s.all_cleaned THEN 'cleaned' ELSE 'partial' END AS outcome,
             s.report_count AS "reportCount"
      FROM (${cleanupsIn(areaId, period)}) s
      ORDER BY s.cleaned_at DESC, s.shift_id, s.campaign_id LIMIT ${take} OFFSET ${skip}`;
  },

  async publishedAt(version: string): Promise<Date | null> {
    const run = await prisma.riskModelRun.findUnique({ where: { version }, select: { publishedAt: true } });
    return run?.publishedAt ?? null;
  },

  /** Forecast cells of a run by tier (cut points as in `riskTier`), for each area that has any. */
  cellsByArea(t: RiskThresholds) {
    return prisma.$queryRaw<{ area_id: number; high: number; medium: number; total: number }[]>(Prisma.sql`
      SELECT area_id,
             (count(*) FILTER (WHERE risk >= ${t.high}))::int AS high,
             (count(*) FILTER (WHERE risk >= ${t.medium} AND risk < ${t.high}))::int AS medium,
             count(*)::int AS total
      FROM risk_cells
      WHERE version = ${t.version} AND area_id IS NOT NULL
      GROUP BY area_id`);
  },

  /** Unhandled reports, for each area that has any report at all. */
  reportsByArea() {
    // shortcut: every report is assigned to its area on read, about 2 s at 50,000 reports; then store
    // area_id on reports by trigger, as grid_key is.
    return prisma.$queryRaw<{ area_id: number | null; awaiting: number; approved: number }[]>(Prisma.sql`
      SELECT area_id_at(latitude, longitude) AS area_id,
             (count(*) FILTER (WHERE campaign_id IS NULL AND status IN (${Prisma.join(AWAITING_STATUSES)})))::int AS awaiting,
             (count(*) FILTER (WHERE campaign_id IS NULL AND status = ${ReportStatus._STATUS_TODO}))::int AS approved
      FROM reports
      WHERE deleted_at IS NULL
      GROUP BY 1`);
  },

  /**
   * Upcoming campaigns, for each area that has any campaign at all. A campaign counts once in each
   * area with one of its meeting points, and outside only when no point lies in an area.
   */
  campaignsByArea() {
    return prisma.$queryRaw<{ area_id: number | null; upcoming: number }[]>(Prisma.sql`
      SELECT a.area_id,
             (count(*) FILTER (WHERE c.status IN (${Prisma.join([...CAMPAIGN_OPEN_STATUSES])})))::int AS upcoming
      FROM (
        SELECT c.id, c.status, array_remove(array_agg(DISTINCT area_id_at(m.latitude, m.longitude)), NULL) AS area_ids
        FROM campaigns c
        LEFT JOIN campaign_meeting_points m ON m.campaign_id = c.id AND m.deleted_at IS NULL
        WHERE c.deleted_at IS NULL
        GROUP BY c.id
      ) c
      LEFT JOIN LATERAL unnest(c.area_ids) AS a(area_id) ON true
      GROUP BY a.area_id`);
  },
};
