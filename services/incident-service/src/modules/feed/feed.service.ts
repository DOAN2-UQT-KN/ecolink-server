import { Prisma } from "@prisma/client";
import { CAMPAIGN_COMPLETION_REPORT_STATUS, SavedResourceType, VoteResourceType } from "@da2/constants";
import prisma from "../../config/prisma.client";
import { haversineKm } from "../campaign/campaign-submit-validation";
import { campaignRegistrationService } from "../campaign/campaign_registration/campaign_registration.service";
import { campaignThanksService } from "../campaign/campaign_thanks/campaign-thanks.service";
import { campaignVerificationService } from "../campaign/campaign_verification/verification.service";
import { voteWeight, nearestDistanceM } from "../campaign/campaign_verification/verification-rules";
import {
  fetchOrganizationOwnersByUserIds,
  fetchUserVoteProfile,
  getUserProfile,
} from "../organization/identity-user.client";
import { reportService } from "../report/report.service";
import { rewardServiceClient, type RewardEarning } from "../reward/reward-service.client";
import { savedResourceRepository } from "../saved_resource/saved_resource.repository";
import { sosService } from "../sos/sos.service";
import { voteService } from "../vote/vote.service";
import { applyFilter, decodeCursor, encodeCursor, interleaveRiskPrompts, rankFeed } from "./feed-rank";
import {
  campaignCandidates,
  doneCandidates,
  reportCandidates,
  riskCandidates,
  sosCandidates,
  viewerOrganizationIds,
  voteCandidates,
  type OpenRound,
  type Origin,
} from "./feed-sources";
import { FEED_RECENT_DAYS, type FeedCandidate, type FeedItem, type FeedPage, type FeedQuery, type RankedCandidate } from "./feed.dto";
import {
  orgActor,
  personOf,
  presentCampaign,
  presentDone,
  presentMilestone,
  presentReport,
  presentRisk,
  presentSos,
  presentVote,
  userActor,
  type OrgForActor,
} from "./feed.presenter";

const DAY_MS = 24 * 60 * 60 * 1000;
const SAMPLE = 5;
const MILESTONE = "REPORT_VOTE_MILESTONE";
const CAMPAIGN_COMPLETION = "CAMPAIGN_COMPLETION";

const idsOf = (page: RankedCandidate[], type: FeedCandidate["type"]) =>
  page.filter((c) => c.type === type).map((c) => c.entityId);

const ORG_SELECT = {
  id: true,
  name: true,
  logoUrl: true,
  trustTier: true,
  tickSuspended: true,
  kycStatus: true,
  verificationExpiresAt: true,
} satisfies Prisma.OrganizationSelect;

/**
 * GET /feed (specs/019): candidates from each source → tiers (`rankFeed`) → filter → risk
 * questions → one page → each type's payload built for the whole page at once. The number of
 * queries does not depend on the page size (constitution S5).
 */
export class FeedService {
  async getPage(q: FeedQuery, now = new Date()): Promise<FeedPage> {
    const origin: Origin | null = q.lat != null && q.lng != null ? { lat: q.lat, lng: q.lng } : null;
    const offset = decodeCursor(q.cursor);
    const orgIds = await viewerOrganizationIds(q.userId);
    const wants = (type: "vote" | "campaign" | "report" | "done") => q.filter === "all" || q.filter === type;
    const allOnly = q.filter === "all";

    const [sos, votes, campaigns, reports, done, risk, earnings] = await Promise.all([
      sosCandidates(origin),
      wants("vote") ? voteCandidates(q.userId, origin, now) : Promise.resolve({ candidates: [], rounds: new Map<string, OpenRound>() }),
      wants("campaign") ? campaignCandidates(origin, orgIds, now) : Promise.resolve([]),
      wants("report") ? reportCandidates(q.userId, origin, now) : Promise.resolve([]),
      wants("done") ? doneCandidates(q.userId, origin, now) : Promise.resolve([]),
      allOnly ? riskCandidates(q.userId, origin) : Promise.resolve({ candidates: [], sites: new Map() }),
      wants("done")
        ? rewardServiceClient.getEarnings({
            userId: q.userId,
            types: [MILESTONE, CAMPAIGN_COMPLETION],
            since: new Date(now.getTime() - FEED_RECENT_DAYS * DAY_MS),
          })
        : Promise.resolve(null),
    ]);

    const milestones: FeedCandidate[] = allOnly
      ? (earnings ?? [])
          .filter((e) => e.type === MILESTONE)
          .map((e) => ({
            key: `milestone:${e.resourceId}:${e.threshold ?? 0}`,
            type: "milestone" as const,
            entityId: e.resourceId,
            distanceM: null,
            createdAt: e.createdAt,
          }))
      : [];

    const ranked = applyFilter(
      rankFeed([...sos, ...votes.candidates, ...campaigns, ...reports, ...done, ...milestones], now),
      q.filter,
    );
    const ordered = interleaveRiskPrompts(ranked, risk.candidates);
    const page = ordered.slice(offset, offset + q.limit);
    const nextCursor = offset + q.limit < ordered.length ? encodeCursor(offset + q.limit) : null;

    const items = await this.build(page, q, origin, now, { rounds: votes.rounds, sites: risk.sites, earnings: earnings ?? [] });
    return { items, nextCursor, meta: { needsLocation: origin == null, generatedAt: now } };
  }

  private async build(
    page: RankedCandidate[],
    q: FeedQuery,
    origin: Origin | null,
    now: Date,
    ctx: { rounds: Map<string, OpenRound>; sites: Map<string, { siteKey: string; address: string; latitude: number; longitude: number }>; earnings: RewardEarning[] },
  ): Promise<FeedItem[]> {
    const sosIds = idsOf(page, "sos").map(Number);
    const roundIds = idsOf(page, "vote");
    const campaignIds = idsOf(page, "campaign");
    const reportIds = idsOf(page, "report");
    const doneIds = idsOf(page, "done");
    const milestoneReportIds = idsOf(page, "milestone");
    const rounds = roundIds.map((id) => ctx.rounds.get(id)).filter((r): r is OpenRound => r != null);
    const allCampaignIds = [...new Set([...campaignIds, ...doneIds, ...rounds.map((r) => r.campaignId)])];

    const [
      sosList,
      roundViews,
      campaignRows,
      shifts,
      registrations,
      campaignVotes,
      savedCampaigns,
      reportRows,
      milestoneReports,
      doneStats,
      thanks,
      voteProfile,
    ] = await Promise.all([
      sosService.summaries(sosIds, { userId: q.userId, role: q.role }),
      campaignVerificationService.feedRoundViews(rounds, q.userId, now),
      allCampaignIds.length
        ? prisma.campaign.findMany({
            where: { id: { in: allCampaignIds } },
            select: {
              id: true,
              title: true,
              titleVi: true,
              titleEn: true,
              description: true,
              descriptionVi: true,
              descriptionEn: true,
              banner: true,
              status: true,
              detailAddress: true,
              latitude: true,
              longitude: true,
              organizationId: true,
              organization: { select: ORG_SELECT },
              _count: { select: { meetingPoints: { where: { deletedAt: null } }, meetingPointReports: true } },
            },
          })
        : Promise.resolve([]),
      campaignRegistrationService.shiftsForCampaigns(campaignIds, q.userId, now),
      campaignIds.length
        ? prisma.campaignShiftRegistration.findMany({
            where: { campaignId: { in: campaignIds }, leftAt: null },
            select: { campaignId: true, userId: true },
            distinct: ["campaignId", "userId"],
            orderBy: { createdAt: "desc" },
          })
        : Promise.resolve([]),
      voteService.getVoteSummariesForResources(VoteResourceType.CAMPAIGN, campaignIds, q.userId),
      campaignIds.length
        ? savedResourceRepository.findActiveSavedResourceIdsForUser(q.userId, SavedResourceType.CAMPAIGN, campaignIds)
        : Promise.resolve(new Set<string>()),
      reportIds.length
        ? prisma.report.findMany({
            where: { id: { in: reportIds } },
            include: { reportMediaFiles: { where: { deletedAt: null } } },
          })
        : Promise.resolve([]),
      milestoneReportIds.length
        ? prisma.report.findMany({ where: { id: { in: milestoneReportIds } }, select: { id: true, title: true } })
        : Promise.resolve([]),
      this.doneStats(doneIds, q.userId),
      campaignThanksService.stateFor(doneIds, q.userId),
      rounds.length ? fetchUserVoteProfile({ userId: q.userId, latitude: origin?.lat ?? 0, longitude: origin?.lng ?? 0 }) : Promise.resolve(null),
    ]);

    const reportDetails = await reportService.detailsForViewer(reportRows, q.userId);

    // One identity call for every person shown: voters, registrants, attendees.
    const personIds = [
      ...[...roundViews.values()].flatMap((v) => v.votes.map((x) => x.userId)),
      ...registrations.map((r) => r.userId),
      ...[...doneStats.values()].flatMap((d) => d.attendeeIds.slice(0, SAMPLE)),
    ];
    const profiles = await fetchOrganizationOwnersByUserIds([...new Set(personIds)]);
    const person = (id: string) => personOf(getUserProfile(profiles, id));

    const sosById = new Map(sosList.map((s) => [String(s.id), s]));
    const campaignById = new Map(campaignRows.map((c) => [c.id, c]));
    const reportById = new Map(reportDetails.map((r) => [r.id, r]));
    const liveById = new Map(reportRows.map((r) => [r.id, r.reportMediaFiles.some((m) => m.captureSource === "LIVE")]));
    const milestoneTitle = new Map(milestoneReports.map((r) => [r.id, r.title]));
    const completionPoints = new Map(
      ctx.earnings.filter((e) => e.type === CAMPAIGN_COMPLETION).map((e) => [e.resourceId, e.points]),
    );
    const org = (campaignId: string) => campaignById.get(campaignId)?.organization as OrgForActor | undefined;

    const items: FeedItem[] = [];
    for (const c of page) {
      const base = {
        id: c.key,
        type: c.type,
        entityId: c.entityId,
        createdAt: c.createdAt,
        rankReason: c.rankReason,
        distanceM: c.distanceM == null ? null : Math.round(c.distanceM),
      };
      switch (c.type) {
        case "sos": {
          const s = sosById.get(c.entityId);
          if (!s) continue;
          items.push({ ...base, actor: null, location: { address: s.meetingPointName, latitude: s.latitude, longitude: s.longitude }, payload: presentSos(s) });
          break;
        }
        case "vote": {
          const v = roundViews.get(c.entityId);
          const r = ctx.rounds.get(c.entityId);
          if (!v || !r) continue;
          const voters = new Map(v.votes.map((x) => [x.userId, person(x.userId)]));
          items.push({
            ...base,
            actor: orgActor(org(v.campaignId), now),
            location: { address: r.meetingPoint.detailAddress ?? r.meetingPoint.name, latitude: r.meetingPoint.latitude, longitude: r.meetingPoint.longitude },
            payload: presentVote(v, r.meetingPoint, voters, this.weightPreview(r, q, origin, voteProfile, now)),
          });
          break;
        }
        case "campaign": {
          const row = campaignById.get(c.entityId);
          if (!row) continue;
          const regs = registrations.filter((x) => x.campaignId === c.entityId);
          items.push({
            ...base,
            actor: orgActor(row.organization as OrgForActor, now),
            location: { address: row.detailAddress, latitude: row.latitude, longitude: row.longitude },
            payload: presentCampaign(
              {
                ...row,
                meetingPointCount: row._count.meetingPoints,
                trashPointCount: row._count.meetingPointReports,
              },
              shifts.get(c.entityId) ?? [],
              {
                count: regs.length,
                sample: regs.slice(0, SAMPLE).map((x) => person(x.userId)).filter((p): p is NonNullable<typeof p> => p != null),
              },
              campaignVotes.get(c.entityId),
              savedCampaigns.has(c.entityId),
              now,
            ),
          });
          break;
        }
        case "report": {
          const r = reportById.get(c.entityId);
          if (!r) continue;
          items.push({
            ...base,
            actor: userActor(r.user),
            location: { address: r.detailAddress ?? null, latitude: r.latitude ?? null, longitude: r.longitude ?? null },
            payload: presentReport(r, q.userId, liveById.get(r.id) === true),
          });
          break;
        }
        case "done": {
          const row = campaignById.get(c.entityId);
          const stats = doneStats.get(c.entityId);
          if (!row || !stats) continue;
          const points = completionPoints.get(c.entityId) ?? 0;
          const mine =
            stats.myAttendedShifts > 0 || points > 0
              ? { attendedShifts: stats.myAttendedShifts, totalShifts: stats.totalShifts, points }
              : null;
          items.push({
            ...base,
            actor: orgActor(row.organization as OrgForActor, now),
            location: { address: row.detailAddress, latitude: row.latitude, longitude: row.longitude },
            payload: presentDone(
              row,
              {
                ...stats,
                attendeesSample: stats.attendeeIds
                  .slice(0, SAMPLE)
                  .map(person)
                  .filter((p): p is NonNullable<typeof p> => p != null),
              },
              mine,
              thanks.get(c.entityId) ?? { thanksCount: 0, thankedByMe: false },
            ),
          });
          break;
        }
        case "risk_prompt": {
          const s = ctx.sites.get(c.entityId);
          if (!s) continue;
          items.push({ ...base, actor: null, location: { address: s.address, latitude: s.latitude, longitude: s.longitude }, payload: presentRisk(s) });
          break;
        }
        case "milestone": {
          const e = ctx.earnings.find((x) => x.type === MILESTONE && `milestone:${x.resourceId}:${x.threshold ?? 0}` === c.key);
          if (!e) continue;
          items.push({
            ...base,
            actor: null,
            location: null,
            payload: presentMilestone({
              reportId: e.resourceId,
              reportTitle: milestoneTitle.get(e.resourceId) ?? null,
              points: e.points,
              threshold: e.threshold,
              expiresAt: e.expiresAt,
            }),
          });
          break;
        }
      }
    }
    return items;
  }

  /**
   * What the viewer's vote would weigh, from the same `voteWeight` the vote endpoint uses. Display
   * only: the vote itself is weighed again with the position sent then.
   */
  private weightPreview(
    r: OpenRound,
    q: FeedQuery,
    origin: Origin | null,
    profile: Awaited<ReturnType<typeof fetchUserVoteProfile>>,
    now: Date,
  ) {
    if (!profile) return null;
    const places = [{ latitude: r.meetingPoint.latitude, longitude: r.meetingPoint.longitude }];
    const distanceM = origin ? nearestDistanceM({ latitude: origin.lat, longitude: origin.lng }, places, haversineKm) : null;
    const w = voteWeight({
      isReporter: r.reporterIds.includes(q.userId),
      gpsDistanceM: q.origin === "gps" ? distanceM : null,
      gpsAccuracyM: null,
      savedLocationDistanceM: q.origin === "home" ? distanceM : null,
      accountCreatedAt: profile.createdAt,
      emailVerified: profile.emailVerified,
      now,
    });
    return { weight: w.weight, reason: w.reason, distanceM: distanceM == null ? null : Math.round(distanceM) };
  }

  /** Summary numbers for a page of completed campaigns: a fixed number of queries. */
  private async doneStats(campaignIds: string[], userId: string) {
    const out = new Map<
      string,
      {
        pairs: Array<{ reportId: string; beforeUrls: string[]; afterUrls: string[] }>;
        attendeeCount: number;
        attendeeIds: string[];
        wasteKg: number;
        cleanedCount: number;
        trashPointCount: number;
        myAttendedShifts: number;
        totalShifts: number;
      }
    >();
    if (campaignIds.length === 0) return out;
    const [attendances, results, completion, shifts] = await Promise.all([
      prisma.campaignShiftAttendance.findMany({
        where: { campaignId: { in: campaignIds }, excludedAt: null },
        select: { campaignId: true, userId: true, shiftId: true },
      }),
      prisma.campaignShiftResult.groupBy({
        by: ["campaignId"],
        where: { campaignId: { in: campaignIds } },
        _sum: { wasteKg: true },
      }),
      prisma.campaignCompletionReport.findMany({
        where: { campaignId: { in: campaignIds } },
        select: { campaignId: true, reportId: true, status: true, beforeUrls: true, afterUrls: true },
      }),
      prisma.campaignShift.groupBy({
        by: ["campaignId"],
        where: { campaignId: { in: campaignIds }, minVolunteers: { gt: 0 } },
        _count: { _all: true },
      }),
    ]);
    const kgOf = new Map(results.map((r) => [r.campaignId, r._sum.wasteKg ?? 0]));
    const shiftsOf = new Map(shifts.map((s) => [s.campaignId, s._count._all]));
    for (const id of campaignIds) {
      const att = attendances.filter((a) => a.campaignId === id);
      const reports = completion.filter((r) => r.campaignId === id);
      const cleaned = reports.filter((r) => r.status === CAMPAIGN_COMPLETION_REPORT_STATUS.CLEANED);
      const attendeeIds = [...new Set(att.map((a) => a.userId))];
      out.set(id, {
        pairs: cleaned
          .filter((r) => r.beforeUrls.length > 0 && r.afterUrls.length > 0)
          .map((r) => ({ reportId: r.reportId, beforeUrls: r.beforeUrls, afterUrls: r.afterUrls })),
        attendeeCount: attendeeIds.length,
        attendeeIds,
        wasteKg: Math.round((kgOf.get(id) ?? 0) * 10) / 10,
        cleanedCount: cleaned.length,
        trashPointCount: reports.length,
        myAttendedShifts: new Set(att.filter((a) => a.userId === userId).map((a) => a.shiftId)).size,
        totalShifts: shiftsOf.get(id) ?? 0,
      });
    }
    return out;
  }
}

export const feedService = new FeedService();
