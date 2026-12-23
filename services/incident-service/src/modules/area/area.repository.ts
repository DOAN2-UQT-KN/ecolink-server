import { CAMPAIGN_OPEN_STATUSES, OWNER_ROLES } from "@da2/constants";
import { Prisma } from "@prisma/client";
import prisma from "../../config/prisma.client";
import { ReportStatus } from "../../constants/status.enum";
import { canBeNotified } from "../organization/nearby-organizations";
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

/** Campaign `c` has a meeting point in the area. */
const meetsIn = (areaId: number) => Prisma.sql`
  c.deleted_at IS NULL
  AND EXISTS (SELECT 1 FROM campaign_meeting_points m
              WHERE m.campaign_id = c.id AND m.deleted_at IS NULL
                AND area_id_at(m.latitude, m.longitude) = ${areaId}::int)`;

const upcomingIn = (areaId: number) => Prisma.sql`
  c.status IN (${Prisma.join([...CAMPAIGN_OPEN_STATUSES])}) AND ${meetsIn(areaId)}`;

/** A period, `from` included and `to` excluded. */
interface Period {
  from: Date;
  to: Date;
}

/** Narrows an admin list to an area, or to the items behind one of its numbers. */
export interface AreaFilter {
  areaId: number;
  view?: "awaiting" | "approved" | "unhandled" | "verified" | "upcoming" | "cleaned";
  /** With `verified` and `cleaned` only; without it, all time. */
  period?: Period;
}

// Columns hold UTC without a zone. Bounds are converted to match, or the session's time zone would shift them.
const within = (column: Prisma.Sql, period?: Period) =>
  period
    ? Prisma.sql`
  ${column} >= ${period.from}::timestamptz AT TIME ZONE 'UTC' AND ${column} < ${period.to}::timestamptz AT TIME ZONE 'UTC'`
    : Prisma.sql`TRUE`;

const verifiedIn = (areaId: number, period?: Period) => Prisma.sql`
  is_verify AND deleted_at IS NULL AND status IS DISTINCT FROM ${ReportStatus._STATUS_INACTIVE}
  AND ${within(Prisma.sql`created_at`, period)}
  AND area_id_at(latitude, longitude) = ${areaId}::int`;

/** "YYYY-MM" in Vietnam (UTC+7 all year) of a UTC column. */
const vietnamMonth = (column: Prisma.Sql) => Prisma.sql`to_char(${column} + interval '7 hours', 'YYYY-MM')`;

/** One row per campaign shift that cleaned cells of the area, judged by those cells only. */
const cleanupsIn = (areaId: number, period?: Period) => Prisma.sql`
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

  /** The area each point lies in, in the order given; null outside every area. */
  async areasAt(points: { latitude: number; longitude: number }[]) {
    const rows = await prisma.$queryRaw<{ id: number | null; name: string | null }[]>`
      SELECT a.id, a.name
      FROM unnest(${points.map((p) => p.latitude)}::float8[], ${points.map((p) => p.longitude)}::float8[])
           WITH ORDINALITY AS p(lat, lng, i)
      LEFT JOIN areas a ON a.id = area_id_at(p.lat, p.lng)
      ORDER BY p.i`;
    return rows.map(({ id, name }) => (id === null ? null : { id, name: name! }));
  },

  /** Locks the area until `tx` ends, so sends about one area run one after the other. */
  async lockArea(tx: Tx, id: number) {
    const [row] = await tx.$queryRaw<{ name: string }[]>`SELECT name FROM areas WHERE id = ${id}::int FOR UPDATE`;
    return row as { name: string } | undefined;
  },

  /**
   * Every organization that can be notified, the most relevant for the area first: registered in it,
   * then by distance from its border to the border of their nearest operating area, those without areas
   * last. Ties: fewest support requests after `since`, then name. `lastAskedAt` is about this area.
   */
  async organizationsByDistance(areaId: number, since: Date, limit: number, offset: number) {
    const [[{ total }], items] = await Promise.all([
      prisma.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total FROM organizations o WHERE ${canBeNotified}`,
      // Ordered by the distance as shown, so rows with the same number are ties. 0.0 means bordering.
      prisma.$queryRaw<
        {
          id: string;
          name: string;
          logoUrl: string | null;
          contactEmail: string | null;
          registered: boolean;
          distanceKm: number | null;
          recentRequestCount: number;
          lastAskedAt: Date | null;
        }[]
      >`
        WITH distances AS MATERIALIZED (
          SELECT a.id, round((ST_Distance(here.geom::geography, a.geom::geography) / 1000)::numeric, 1)::float8 AS km
          FROM areas a JOIN areas here ON here.id = ${areaId}::int
          WHERE EXISTS (SELECT 1 FROM organization_areas oa WHERE oa.area_id = a.id)
        ), nearest AS (
          SELECT oa.organization_id, bool_or(d.id = ${areaId}::int) AS registered, min(d.km) AS km
          FROM organization_areas oa JOIN distances d ON d.id = oa.area_id
          GROUP BY 1
        ), recent AS (
          SELECT organization_id, count(*)::int AS total, max(created_at) FILTER (WHERE area_id = ${areaId}::int) AS asked_at
          FROM area_support_requests
          WHERE created_at > ${since}::timestamptz AT TIME ZONE 'UTC'
          GROUP BY 1
        )
        SELECT o.id, o.name, o.logo_url AS "logoUrl", o.contact_email AS "contactEmail", coalesce(n.registered, false) AS registered,
               n.km AS "distanceKm", coalesce(r.total, 0) AS "recentRequestCount", r.asked_at AS "lastAskedAt"
        FROM organizations o
        LEFT JOIN nearest n ON n.organization_id = o.id
        LEFT JOIN recent r ON r.organization_id = o.id
        WHERE ${canBeNotified}
        ORDER BY coalesce(n.registered, false) DESC, n.km NULLS LAST, coalesce(r.total, 0),
                 o.name COLLATE "vi-x-icu", o.id
        LIMIT ${limit} OFFSET ${offset}`,
    ]);
    return { total, items };
  },

  /** Those of `organizationIds` that can be notified, with their owners in `members`. */
  async organizationsToAsk(organizationIds: string[], tx: Tx) {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT o.id FROM organizations o WHERE o.id = ANY(${organizationIds}::uuid[]) AND ${canBeNotified}`;
    const owners = { deletedAt: null, role: { in: [...OWNER_ROLES] } };
    return tx.organization.findMany({
      where: { id: { in: rows.map((r) => r.id) } },
      select: { id: true, name: true, slug: true, members: { where: owners, select: { userId: true } } },
    });
  },

  /** Support requests to these organizations, about any area, made after `since`. */
  supportRequestsSince(organizationIds: string[], since: Date, tx: Tx) {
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
      include: { organization: { select: { name: true, logoUrl: true, contactEmail: true } } },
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
      WHERE ${verifiedIn(areaId, period)}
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

  // shortcut: the ids go back as bind parameters, at most 32,767; join the area in the list query before that.
  /** Ids of the reports in an area, or behind one of its numbers. */
  async reportIds({ areaId, view, period }: AreaFilter) {
    const condition =
      view === "verified"
        ? verifiedIn(areaId, period)
        : view === "awaiting"
          ? unhandledIn(areaId, AWAITING_STATUSES)
          : view === "approved"
            ? unhandledIn(areaId, [ReportStatus._STATUS_TODO])
            : view === "unhandled"
              ? unhandledIn(areaId)
              : Prisma.sql`deleted_at IS NULL AND area_id_at(latitude, longitude) = ${areaId}::int`;
    const rows = await prisma.$queryRaw<{ id: string }[]>`SELECT id FROM reports WHERE ${condition}`;
    return rows.map((r) => r.id);
  },

  /** Ids of the campaigns meeting in an area, or behind one of its numbers. */
  async campaignIds({ areaId, view, period }: AreaFilter) {
    const rows = await prisma.$queryRaw<{ id: string }[]>(
      view === "cleaned"
        ? Prisma.sql`SELECT DISTINCT s.campaign_id AS id FROM (${cleanupsIn(areaId, period)}) s`
        : Prisma.sql`SELECT c.id FROM campaigns c WHERE ${view === "upcoming" ? upcomingIn(areaId) : meetsIn(areaId)}`,
    );
    return rows.map((r) => r.id);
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
   * Campaigns of every status, for each area that has any. A campaign counts once in each
   * area with one of its meeting points, and outside only when no point lies in an area.
   */
  campaignsByArea() {
    return prisma.$queryRaw<{ area_id: number | null; status: number; total: number }[]>(Prisma.sql`
      SELECT a.area_id, c.status, count(*)::int AS total
      FROM (
        SELECT c.id, c.status, array_remove(array_agg(DISTINCT area_id_at(m.latitude, m.longitude)), NULL) AS area_ids
        FROM campaigns c
        LEFT JOIN campaign_meeting_points m ON m.campaign_id = c.id AND m.deleted_at IS NULL
        WHERE c.deleted_at IS NULL
        GROUP BY c.id
      ) c
      LEFT JOIN LATERAL unnest(c.area_ids) AS a(area_id) ON true
      GROUP BY a.area_id, c.status
      ORDER BY c.status`);
  },
};
