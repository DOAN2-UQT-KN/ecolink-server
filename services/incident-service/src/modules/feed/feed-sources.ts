import { Prisma } from "@prisma/client";
import { CampaignStatus, SOS_LIVE_STATES } from "@da2/constants";
import prisma from "../../config/prisma.client";
import {
  REPORT_STATUS_ACCEPTED,
  REPORT_STATUS_IN_REVIEW,
  REPORT_STATUS_PENDING_VERIFICATION,
  REPORT_STATUS_REJECTED,
} from "../../constants/report-verification";
import { haversineKm } from "../campaign/campaign-submit-validation";
import { campaignVerificationService } from "../campaign/campaign_verification/verification.service";
import { riskSiteService, type RiskPrompt } from "../risk_site/risk-site.service";
import { FEED_RADIUS_M, FEED_RECENT_DAYS, type FeedCandidate } from "./feed.dto";

// shortcut: posts are assembled at read time, move to a feed_items table if the first page p95 > 600 ms server side (specs/019 R1).

const DAY_MS = 24 * 60 * 60 * 1000;
/** Newest "Chờ xử lý" reports considered around the viewer. */
const REPORT_CAP = 300;
/** Without a location: newest campaigns city-wide. */
const CITY_CAP = 100;

export interface Origin {
  lat: number;
  lng: number;
}

const point = (o: Origin) => Prisma.sql`ST_SetSRID(ST_MakePoint(${o.lng}, ${o.lat}), 4326)::geography`;
const geog = (lat: Prisma.Sql, lng: Prisma.Sql) => Prisma.sql`ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography`;
const metres = (o: Origin | null, lat: number | null, lng: number | null) =>
  o && lat != null && lng != null
    ? haversineKm({ latitude: o.lat, longitude: o.lng }, { latitude: lat, longitude: lng }) * 1000
    : null;

/** Organizations the viewer belongs to: their campaigns show whatever the distance. */
export async function viewerOrganizationIds(userId: string): Promise<string[]> {
  const rows = await prisma.organizationMember.findMany({
    where: { userId, deletedAt: null },
    select: { organizationId: true },
  });
  return rows.map((r) => r.organizationId);
}

/** Live SOS within 3 km; none without a location (the rule is a radius). */
export async function sosCandidates(origin: Origin | null): Promise<FeedCandidate[]> {
  if (!origin) return [];
  const rows = await prisma.$queryRaw<Array<{ id: number; created_at: Date; distance: number }>>`
    SELECT id, created_at, ST_Distance(${geog(Prisma.sql`latitude`, Prisma.sql`longitude`)}, ${point(origin)}) AS distance
    FROM sos
    WHERE deleted_at IS NULL AND state IN (${Prisma.join(SOS_LIVE_STATES)})
      AND ST_DWithin(${geog(Prisma.sql`latitude`, Prisma.sql`longitude`)}, ${point(origin)}, ${FEED_RADIUS_M.sos})`;
  return rows.map((r) => ({
    key: `sos:${r.id}`,
    type: "sos",
    entityId: String(r.id),
    distanceM: Number(r.distance),
    createdAt: r.created_at,
  }));
}

export type OpenRound = Awaited<ReturnType<typeof campaignVerificationService.openRoundsForFeed>>[number];

/**
 * Open verification rounds within 5 km, or any the viewer reported a trash point of; with whether
 * the viewer may vote (same rule as the vote endpoint, batched).
 */
export async function voteCandidates(
  userId: string,
  origin: Origin | null,
  now: Date,
): Promise<{ candidates: FeedCandidate[]; rounds: Map<string, OpenRound> }> {
  const all = await campaignVerificationService.openRoundsForFeed(now);
  const kept = all
    .map((r) => ({ r, distanceM: metres(origin, r.meetingPoint.latitude, r.meetingPoint.longitude) }))
    .filter(({ r, distanceM }) => !origin || r.reporterIds.includes(userId) || (distanceM ?? Infinity) <= FEED_RADIUS_M.near);
  if (kept.length === 0) return { candidates: [], rounds: new Map() };
  const campaigns = await prisma.campaign.findMany({
    where: { id: { in: [...new Set(kept.map(({ r }) => r.campaignId))] } },
    select: {
      id: true,
      organizationId: true,
      createdBy: true,
      campaignManagers: { where: { deletedAt: null }, select: { userId: true } },
    },
  });
  const blocks = await campaignVerificationService.voterBlocks(
    userId,
    campaigns.map((c) => ({ ...c, managerIds: c.campaignManagers.map((m) => m.userId) })),
  );
  return {
    rounds: new Map(kept.map(({ r }) => [r.id, r])),
    candidates: kept.map(({ r, distanceM }) => ({
      key: `vote:${r.id}`,
      type: "vote",
      entityId: r.id,
      distanceM,
      createdAt: r.createdAt,
      canVote: blocks.get(r.campaignId) == null,
      isReporter: r.reporterIds.includes(userId),
      windowEndsAt: r.windowEndsAt,
    })),
  };
}

/** Upcoming or running campaigns with a meeting point within 5 km, or of the viewer's organizations. */
export async function campaignCandidates(origin: Origin | null, orgIds: string[], now: Date): Promise<FeedCandidate[]> {
  const in72h = new Date(now.getTime() + 3 * DAY_MS);
  const distance = origin
    ? Prisma.sql`MIN(ST_Distance(${geog(Prisma.sql`mp.latitude`, Prisma.sql`mp.longitude`)}, ${point(origin)}))`
    : Prisma.sql`NULL::float8`;
  const near = origin ? Prisma.sql`${distance} <= ${FEED_RADIUS_M.near}` : Prisma.sql`TRUE`;
  const rows = await prisma.$queryRaw<Array<{ id: string; created_at: Date; distance: number | null; short_soon: boolean }>>`
    SELECT c.id, COALESCE(c.approved_at, c.created_at) AS created_at, ${distance} AS distance,
      EXISTS (
        SELECT 1 FROM campaign_shifts s
        WHERE s.campaign_id = c.id AND s.min_volunteers > 0 AND s.start_at > ${now} AND s.start_at <= ${in72h}
          AND (SELECT COUNT(*) FROM campaign_shift_registrations r WHERE r.shift_id = s.id AND r.left_at IS NULL) < s.min_volunteers
      ) AS short_soon
    FROM campaigns c
    LEFT JOIN campaign_meeting_points mp ON mp.campaign_id = c.id AND mp.deleted_at IS NULL
    WHERE c.deleted_at IS NULL AND c.status IN (${CampaignStatus.UPCOMING}, ${CampaignStatus.ACTIVE})
    GROUP BY c.id
    HAVING ${near} OR c.organization_id = ANY(${orgIds}::uuid[])
    ORDER BY created_at DESC
    LIMIT ${origin ? 1000 : CITY_CAP}`;
  return rows.map((r) => ({
    key: `campaign:${r.id}`,
    type: "campaign",
    entityId: r.id,
    distanceM: r.distance == null ? null : Number(r.distance),
    createdAt: r.created_at,
    shortSoon: r.short_soon,
  }));
}

/**
 * "Chờ xử lý" (accepted, not taken by a campaign) reports within 5 km, plus the viewer's own of the
 * last 14 days in any verification state. Nobody else ever gets an unaccepted report (FR-021).
 */
export async function reportCandidates(userId: string, origin: Origin | null, now: Date): Promise<FeedCandidate[]> {
  const since = new Date(now.getTime() - FEED_RECENT_DAYS * DAY_MS);
  const distance = origin ? Prisma.sql`ST_Distance(location, ${point(origin)})` : Prisma.sql`NULL::float8`;
  const near = origin ? Prisma.sql`ST_DWithin(location, ${point(origin)}, ${FEED_RADIUS_M.near})` : Prisma.sql`TRUE`;
  const [others, mine] = await Promise.all([
    prisma.$queryRaw<Array<{ id: string; created_at: Date; distance: number | null }>>`
      SELECT id, created_at, ${distance} AS distance
      FROM reports
      WHERE deleted_at IS NULL AND status = ${REPORT_STATUS_ACCEPTED}
        AND user_id IS DISTINCT FROM ${userId}::uuid AND ${near}
      ORDER BY created_at DESC
      LIMIT ${REPORT_CAP}`,
    prisma.report.findMany({
      where: {
        userId,
        deletedAt: null,
        createdAt: { gte: since },
        status: {
          in: [REPORT_STATUS_PENDING_VERIFICATION, REPORT_STATUS_IN_REVIEW, REPORT_STATUS_REJECTED, REPORT_STATUS_ACCEPTED],
        },
      },
      select: { id: true, createdAt: true, latitude: true, longitude: true },
    }),
  ]);
  return [
    ...others.map((r) => ({ id: r.id, createdAt: r.created_at, distanceM: r.distance == null ? null : Number(r.distance) })),
    ...mine.map((r) => ({ id: r.id, createdAt: r.createdAt, distanceM: metres(origin, r.latitude, r.longitude) })),
  ].map((r) => ({ key: `report:${r.id}`, type: "report", entityId: r.id, distanceM: r.distanceM, createdAt: r.createdAt }));
}

/** Campaigns completed in the last 14 days, within 5 km or attended by the viewer. */
export async function doneCandidates(userId: string, origin: Origin | null, now: Date): Promise<FeedCandidate[]> {
  const since = new Date(now.getTime() - FEED_RECENT_DAYS * DAY_MS);
  const distance = origin
    ? Prisma.sql`MIN(ST_Distance(${geog(Prisma.sql`mp.latitude`, Prisma.sql`mp.longitude`)}, ${point(origin)}))`
    : Prisma.sql`NULL::float8`;
  const near = origin ? Prisma.sql`${distance} <= ${FEED_RADIUS_M.near}` : Prisma.sql`TRUE`;
  const rows = await prisma.$queryRaw<Array<{ id: string; completed_at: Date; distance: number | null }>>`
    SELECT c.id, done.completed_at, ${distance} AS distance
    FROM campaigns c
    CROSS JOIN LATERAL (
      SELECT COALESCE(
        (SELECT MAX(l.created_at) FROM campaign_status_logs l WHERE l.campaign_id = c.id AND l.to_status = ${CampaignStatus.COMPLETED}),
        c.updated_at
      ) AS completed_at
    ) done
    LEFT JOIN campaign_meeting_points mp ON mp.campaign_id = c.id AND mp.deleted_at IS NULL
    WHERE c.deleted_at IS NULL AND c.status = ${CampaignStatus.COMPLETED} AND done.completed_at >= ${since}
    GROUP BY c.id, done.completed_at
    HAVING ${near}
      OR EXISTS (SELECT 1 FROM campaign_shift_attendances a WHERE a.campaign_id = c.id AND a.user_id = ${userId}::uuid)`;
  return rows.map((r) => ({
    key: `done:${r.id}`,
    type: "done",
    entityId: r.id,
    distanceM: r.distance == null ? null : Number(r.distance),
    createdAt: r.completed_at,
  }));
}

/** Cells within 1 km to ask the user about (high cells, requested cells, a sample of others). */
export async function riskCandidates(
  userId: string,
  origin: Origin | null,
): Promise<{ candidates: FeedCandidate[]; sites: Map<string, RiskPrompt> }> {
  if (!origin) return { candidates: [], sites: new Map() };
  const sites = await riskSiteService.unansweredNear(userId, origin.lat, origin.lng, FEED_RADIUS_M.risk);
  const id = (s: RiskPrompt) => `${s.version}:${s.cellKey}`;
  return {
    sites: new Map(sites.map((s) => [id(s), s])),
    candidates: sites.map((s) => ({
      key: `risk_prompt:${id(s)}`,
      type: "risk_prompt",
      entityId: id(s),
      distanceM: s.distanceM,
      createdAt: new Date(0),
    })),
  };
}
