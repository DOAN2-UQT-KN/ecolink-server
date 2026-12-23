import { CAMPAIGN_OPEN_STATUSES } from "@da2/constants";
import type { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import prisma from "../../config/prisma.client";
import { HttpError, HTTP_STATUS } from "../../constants/http-status";
import { OutboxEventType } from "../../outbox/outbox.types";
import { emitOutbox } from "../../outbox/outbox.writer";
import { decodeCursor, encodeCursor } from "../feed/feed-rank";
import {
  fetchActiveUserIdsInPolygonsStrict,
  fetchOrganizationOwnersByUserIds,
  filterActiveUserIdsForNotificationKindStrict,
  getUserProfile,
} from "../organization/identity-user.client";
import { activeRiskThresholds } from "../risk_cell/risk-tier";
import { riskSiteService } from "../risk_site/risk-site.service";
import {
  areaRisk,
  areaSuggestion,
  VIETNAM_OFFSET_MS,
  vietnamMonthStart,
  type AreaRisk,
  type AreaSuggestion,
} from "./area-rules";
import { areaRepository } from "./area.repository";
import { operatingAreasOf } from "./operating-areas";

interface AreaCounts {
  awaitingModerationCount: number;
  approvedReportCount: number;
  unhandledCount: number;
  upcomingCampaignCount: number;
}

interface AreaRow extends AreaCounts {
  id: number;
  name: string;
  riskLevel: AreaRisk;
  /** The upcoming campaigns by status; adds up to `upcomingCampaignCount`. */
  campaignsByStatus: { status: number; count: number }[];
  suggestion: AreaSuggestion;
}

interface AreaOverview {
  /** Null when no run is active. */
  forecast: { version: string; publishedAt: Date | null } | null;
  items: AreaRow[];
  outside: AreaCounts;
}

type SkippedOrganization =
  | { organizationId: string; reason: "NOT_ELIGIBLE" }
  | { organizationId: string; reason: "ALREADY_ASKED"; nextAllowedAt: Date };

const RISK_ORDER: AreaRisk[] = ["high", "medium", "low", "none"];

/** How long an organization is not asked again about the same area. */
const SUPPORT_WAIT_MS = 7 * 24 * 60 * 60 * 1000;

const areaNotFound = () => new HttpError(HTTP_STATUS.NOT_FOUND.withMessage("Area not found"));

/** How long an area is not invited again after an invitation that reached someone. */
const INVITE_WAIT_MS = 7 * 24 * 60 * 60 * 1000;

/** How long a resident is not notified again, whichever area invites. */
const RESIDENT_WAIT_MS = 7 * 24 * 60 * 60 * 1000;

const RESIDENTS_PER_EVENT = 100;

/** What an invitation for the area would include now, and why it cannot be sent (first reason wins). */
async function verificationState(areaId: number, db?: Prisma.TransactionClient) {
  const thresholds = await activeRiskThresholds(db);
  const [spots, waiting] = await Promise.all([
    thresholds ? riskSiteService.areaSpots(areaId, thresholds, db) : { openKeys: [], hasTrash: 0, noTrash: 0, disputed: 0 },
    areaRepository.lastInvitationOf(areaId, new Date(Date.now() - INVITE_WAIT_MS), db),
  ]);
  const nextAllowedAt = waiting && new Date(waiting.createdAt.getTime() + INVITE_WAIT_MS);
  const blockedReason = !thresholds
    ? ("NO_FORECAST" as const)
    : spots.openKeys.length === 0
      ? ("NO_SPOT_LEFT" as const)
      : nextAllowedAt
        ? ("COOLDOWN" as const)
        : null;
  return { version: thresholds?.version ?? null, spots, nextAllowedAt, blockedReason };
}

/** The forecast and spots an invitation would cover now; 409 when it cannot be sent. */
async function invitable(areaId: number, db?: Prisma.TransactionClient) {
  const { version, spots, nextAllowedAt, blockedReason } = await verificationState(areaId, db);
  if (version === null || blockedReason) {
    throw new HttpError(
      blockedReason === "COOLDOWN" ? HTTP_STATUS.AREA_INVITE_COOLDOWN : HTTP_STATUS.AREA_NO_SPOT_TO_VERIFY,
      nextAllowedAt ? { nextAllowedAt } : undefined,
    );
  }
  return { version, cellKeys: spots.openKeys };
}

/**
 * Active accounts living near the area (saved location or past report) that accept verification
 * invitations. 503 unless every lookup succeeds: an outage must not look like "nobody nearby".
 */
async function residentsNear(areaId: number): Promise<string[]> {
  try {
    const reporters = await areaRepository.reportersNear(areaId);
    const located = await fetchActiveUserIdsInPolygonsStrict(await areaRepository.nearbyRings(areaId));
    return await filterActiveUserIdsForNotificationKindStrict({
      userIds: [...reporters, ...located],
      kind: "AREA_VERIFY_INVITE",
    });
  } catch (error) {
    // Message only: the error object may carry resident ids or a polygon.
    console.error("Area resident lookup error:", error instanceof Error ? error.message : "unknown");
    throw new HttpError(HTTP_STATUS.RESIDENT_LOOKUP_UNAVAILABLE);
  }
}

/** The last `count` Vietnam calendar months, the current one included: names oldest first, and their bounds. */
function lastMonths(count: number) {
  const local = new Date(Date.now() + VIETNAM_OFFSET_MS);
  const [year, month] = [local.getUTCFullYear(), local.getUTCMonth()];
  return {
    names: Array.from({ length: count }, (_, i) =>
      new Date(Date.UTC(year, month - (count - 1 - i), 1)).toISOString().slice(0, 7),
    ),
    period: { from: vietnamMonthStart(year, month - (count - 1)), to: vietnamMonthStart(year, month + 1) },
  };
}

async function requireArea(areaId: number): Promise<void> {
  if (!(await areaRepository.area(areaId))) throw areaNotFound();
}

/** One page of one of an area's lists; 404 for an unknown area. */
async function areaPage<T>(
  list: (areaId: number, limit: number, offset: number) => Promise<{ total: number; items: T[] }>,
  areaId: number,
  page: number,
  limit: number,
) {
  await requireArea(areaId);
  const { total, items } = await list(areaId, limit, (page - 1) * limit);
  return { items, total, page, limit, totalPages: Math.ceil(total / limit) };
}

/** Admin area dashboard. */
export const areaService = {
  /** Unhandled reports of an area, oldest first. */
  reports: (areaId: number, page: number, limit: number) =>
    areaPage(areaRepository.unhandledReportsOf, areaId, page, limit),

  /** Upcoming campaigns of an area, earliest first. */
  campaigns: (areaId: number, page: number, limit: number) =>
    areaPage(areaRepository.upcomingCampaignsOf, areaId, page, limit),

  /** Every organization that can be notified, the most relevant for the area first. */
  async organizations(areaId: number, page: number, limit: number) {
    const since = new Date(Date.now() - SUPPORT_WAIT_MS);
    const data = await areaPage(
      (id, take, skip) => areaRepository.organizationsByDistance(id, since, take, skip),
      areaId,
      page,
      limit,
    );
    const areasOf = await operatingAreasOf(data.items.map((o) => o.id));
    return {
      ...data,
      items: data.items.map((o) => ({
        ...o,
        // Sorted by name already; this area moves to the front.
        operatingAreas: (areasOf.get(o.id) ?? []).sort((a, b) => Number(b.id === areaId) - Number(a.id === areaId)),
        nextAllowedAt: o.lastAskedAt && new Date(o.lastAskedAt.getTime() + SUPPORT_WAIT_MS),
      })),
    };
  },

  /**
   * Asks the owners of the chosen organizations to support the area. Those that can no longer be
   * notified or were asked about it in the last 7 days are skipped; 409 with the same list when none is left.
   */
  async sendSupportRequests(areaId: number, organizationIds: string[], note: string | null, sentBy: string) {
    return prisma.$transaction(
      async (tx) => {
        const area = await areaRepository.lockArea(tx, areaId);
        if (!area) throw areaNotFound();

        // Taken and read under the lock: a send that waited sees the rows of the one before it.
        const now = new Date();
        const organizations = await areaRepository.organizationsToAsk(organizationIds, tx);
        const eligible = new Map(organizations.map((o) => [o.id, o]));
        const since = new Date(now.getTime() - SUPPORT_WAIT_MS);
        const recent = await areaRepository.supportRequestsSince(organizationIds, since, tx);
        const askedAt = new Map(recent.filter((r) => r.areaId === areaId).map((r) => [r.organizationId, r.createdAt]));

        const skipped: SkippedOrganization[] = [];
        const accepted = organizationIds.flatMap((organizationId) => {
          const organization = eligible.get(organizationId);
          const asked = askedAt.get(organizationId);
          if (organization && !asked) return [{ id: randomUUID(), organization }];
          skipped.push(
            organization && asked
              ? { organizationId, reason: "ALREADY_ASKED", nextAllowedAt: new Date(asked.getTime() + SUPPORT_WAIT_MS) }
              : { organizationId, reason: "NOT_ELIGIBLE" },
          );
          return [];
        });
        if (accepted.length === 0) throw new HttpError(HTTP_STATUS.AREA_SUPPORT_NOT_SENT, { skipped });

        const approvedReportCount = await areaRepository.approvedReportCount(tx, areaId);
        await tx.areaSupportRequest.createMany({
          data: accepted.map(({ id, organization }) => ({
            id,
            areaId,
            organizationId: organization.id,
            sentBy,
            note,
            approvedReportCount,
            createdAt: now,
          })),
        });
        for (const { id, organization } of accepted) {
          await emitOutbox(tx, {
            aggregateType: "area_support_request",
            aggregateId: id,
            eventType: OutboxEventType.WEBSITE_NOTIFICATION,
            dedupKey: `AREA_SUPPORT_REQUEST:${id}`,
            payload: {
              kind: "AREA_SUPPORT_REQUEST",
              userIds: organization.members.map((m) => m.userId),
              payload: {
                areaName: area.name,
                // The template reads an empty string as "none is waiting".
                approvedReportCount: approvedReportCount ? String(approvedReportCount) : "",
                note: note ?? "",
                organizationId: organization.id,
                organizationName: organization.name,
                organizationSlug: organization.slug,
              },
            },
          });
        }
        return {
          sent: accepted.map(({ id, organization }) => ({
            id,
            organizationId: organization.id,
            organizationName: organization.name,
          })),
          skipped,
        };
      },
      // The wait for the area lock counts too.
      { timeout: 30_000 },
    );
  },

  /** Past support requests of an area, newest first. A sender identity cannot name is null. */
  async supportRequests(areaId: number, cursor: string | undefined, limit: number) {
    await requireArea(areaId);
    const offset = decodeCursor(cursor);
    // One extra row tells whether another page follows.
    const rows = await areaRepository.supportRequestsOf(areaId, limit + 1, offset);
    const page = rows.slice(0, limit);
    const senders = await fetchOrganizationOwnersByUserIds([...new Set(page.map((r) => r.sentBy))]);
    return {
      items: page.map((r) => ({
        id: r.id,
        organizationId: r.organizationId,
        organizationName: r.organization.name,
        organizationLogoUrl: r.organization.logoUrl,
        organizationContactEmail: r.organization.contactEmail,
        sentByName: getUserProfile(senders, r.sentBy)?.name || null,
        note: r.note,
        approvedReportCount: r.approvedReportCount,
        createdAt: r.createdAt,
      })),
      nextCursor: rows.length > limit ? encodeCursor(offset + limit) : null,
    };
  },

  /** Verified reports and cleanups of an area per month; `from` and `to` are the first and last month. */
  async history(areaId: number, monthCount: number) {
    await requireArea(areaId);
    const { names, period } = lastMonths(monthCount);
    const [reportRows, cleanupRows] = await Promise.all([
      areaRepository.verifiedReportsByMonth(areaId, period),
      areaRepository.cleanupsByMonth(areaId, period),
    ]);
    const reports = new Map(reportRows.map((r) => [r.month, r.total]));
    const cleanups = new Map(cleanupRows.map((r) => [r.month, r.total]));
    const months = names.map((month) => ({
      month,
      reportCount: reports.get(month) ?? 0,
      cleanupCount: cleanups.get(month) ?? 0,
    }));
    return {
      from: names[0],
      to: names[names.length - 1],
      totalReports: months.reduce((n, m) => n + m.reportCount, 0),
      totalCleanups: months.reduce((n, m) => n + m.cleanupCount, 0),
      months,
    };
  },

  /** Cleanups of an area in the same period, newest first. */
  async cleanups(areaId: number, monthCount: number, cursor: string | undefined, limit: number) {
    await requireArea(areaId);
    const offset = decodeCursor(cursor);
    // One extra row tells whether another page follows.
    const rows = await areaRepository.cleanupsOf(areaId, lastMonths(monthCount).period, limit + 1, offset);
    return { items: rows.slice(0, limit), nextCursor: rows.length > limit ? encodeCursor(offset + limit) : null };
  },

  /** The area's High and Medium forecast cells, for its map. */
  async riskCells(areaId: number) {
    await requireArea(areaId);
    return riskSiteService.areaMap(areaId);
  },

  /** The area's High spots by what is known about them, and whether it can be invited. */
  async verification(areaId: number) {
    await requireArea(areaId);
    const [{ version, spots, nextAllowedAt, blockedReason }, last] = await Promise.all([
      verificationState(areaId),
      areaRepository.lastInvitationOf(areaId),
    ]);
    const senders = last && (await fetchOrganizationOwnersByUserIds([last.sentBy]));
    return {
      forecastVersion: version,
      highSpotCount: spots.openKeys.length + spots.hasTrash + spots.noTrash + spots.disputed,
      hasTrashCount: spots.hasTrash,
      noTrashCount: spots.noTrash,
      disputedCount: spots.disputed,
      unansweredCount: spots.openKeys.length,
      blockedReason,
      nextAllowedAt,
      lastInvitation: last && {
        createdAt: last.createdAt,
        sentByName: getUserProfile(senders!, last.sentBy)?.name || null,
        forecastVersion: last.version,
        spotCount: last.cellKeys.length,
        notifiedCount: last.notifiedCount,
        skippedCount: last.skippedCount,
      },
    };
  },

  /**
   * Invites residents near the area to check its open High spots. Those notified in the last 7 days
   * are skipped. Only an invitation that reached someone starts the area's own 7-day wait.
   */
  async sendVerificationInvitation(areaId: number, sentBy: string) {
    await requireArea(areaId);
    await invitable(areaId);
    // Before the transaction: no HTTP call while the area is locked.
    const residents = await residentsNear(areaId);
    return prisma.$transaction(
      async (tx) => {
        const area = await areaRepository.lockArea(tx, areaId);
        if (!area) throw areaNotFound();

        // Again under the lock: a send that waited sees the invitation of the one before it.
        const { version, cellKeys } = await invitable(areaId, tx);
        const now = new Date();
        const since = new Date(now.getTime() - RESIDENT_WAIT_MS);
        const notified = await areaRepository.claimResidents(tx, residents, now, since);
        const skippedCount = residents.length - notified.length;

        const { id } = await tx.areaVerificationInvitation.create({
          data: {
            id: randomUUID(),
            areaId,
            version,
            cellKeys,
            sentBy,
            notifiedCount: notified.length,
            skippedCount,
            createdAt: now,
          },
          select: { id: true },
        });
        for (let i = 0; i < notified.length; i += RESIDENTS_PER_EVENT) {
          await emitOutbox(tx, {
            aggregateType: "area_verification_invitation",
            aggregateId: id,
            eventType: OutboxEventType.WEBSITE_NOTIFICATION,
            dedupKey: `AREA_VERIFY_INVITE:${id}:${i / RESIDENTS_PER_EVENT}`,
            payload: {
              kind: "AREA_VERIFY_INVITE",
              userIds: notified.slice(i, i + RESIDENTS_PER_EVENT),
              payload: { areaName: area.name },
            },
          });
        }
        return {
          spotCount: cellKeys.length,
          notifiedCount: notified.length,
          skippedCount,
          nextAllowedAt: notified.length ? new Date(now.getTime() + INVITE_WAIT_MS) : null,
        };
      },
      // Waiting for the area, or for a resident another area is inviting, counts too.
      { timeout: 30_000 },
    );
  },

  /** Every area with a forecast cell, report or campaign, most urgent first, and what lies outside them all. */
  async overview(): Promise<AreaOverview> {
    const thresholds = await activeRiskThresholds();
    const [publishedAt, areas, cellRows, reportRows, campaignRows] = await Promise.all([
      thresholds && areaRepository.publishedAt(thresholds.version),
      areaRepository.areas(),
      thresholds ? areaRepository.cellsByArea(thresholds) : [],
      areaRepository.reportsByArea(),
      areaRepository.campaignsByArea(),
    ]);
    const cells = new Map(cellRows.map((r) => [r.area_id, r]));
    const reports = new Map(reportRows.map((r) => [r.area_id, r]));
    // An area with only closed campaigns keeps an empty entry: it is listed too.
    const campaigns = new Map<number | null, AreaRow["campaignsByStatus"]>(campaignRows.map((r) => [r.area_id, []]));
    for (const { area_id, status, total } of campaignRows) {
      if (CAMPAIGN_OPEN_STATUSES.includes(status)) campaigns.get(area_id)!.push({ status, count: total });
    }

    const counts = (areaId: number | null): AreaCounts => {
      const { awaiting, approved } = reports.get(areaId) ?? { awaiting: 0, approved: 0 };
      return {
        awaitingModerationCount: awaiting,
        approvedReportCount: approved,
        unhandledCount: awaiting + approved,
        upcomingCampaignCount: (campaigns.get(areaId) ?? []).reduce((n, c) => n + c.count, 0),
      };
    };

    const items = areas
      .filter(({ id }) => cells.has(id) || reports.has(id) || campaigns.has(id))
      .map(({ id, name }): AreaRow => {
        const c = counts(id);
        const riskLevel = areaRisk(cells.get(id) ?? { high: 0, medium: 0, total: 0 });
        const suggestion = areaSuggestion({
          risk: riskLevel,
          unhandled: c.unhandledCount,
          upcoming: c.upcomingCampaignCount,
        });
        return { id, name, riskLevel, ...c, campaignsByStatus: campaigns.get(id) ?? [], suggestion };
      })
      // Names are compared here, not in SQL: the database's collation differs per environment.
      .sort(
        (a, b) =>
          RISK_ORDER.indexOf(a.riskLevel) - RISK_ORDER.indexOf(b.riskLevel) ||
          b.unhandledCount - a.unhandledCount ||
          a.name.localeCompare(b.name, "vi"),
      );
    return {
      forecast: thresholds && { version: thresholds.version, publishedAt },
      items,
      outside: counts(null),
    };
  },
};
