import { isOrganizationVerified, type OrganizationTrustFields } from "@da2/constants";
import {
  REPORT_STATUS_ACCEPTED,
  REPORT_STATUS_IN_REVIEW,
  REPORT_STATUS_PENDING_VERIFICATION,
  REPORT_STATUS_REJECTED,
} from "../../constants/report-verification";
import { GlobalStatus } from "../../constants/status.enum";
import type { FeedRoundView } from "../campaign/campaign_verification/verification.service";
import type { RegistrationOptionShift } from "../campaign/campaign_registration/campaign_registration.service";
import type { OrganizationOwnerResponse } from "../organization/organization.dto";
import type { ReportDetailResponse } from "../report/report.dto";
import type { SosSummary } from "../sos/sos.dto";
import type { ResourceVoteSummary } from "../vote/vote.dto";
import type { FeedActor } from "./feed.dto";

/**
 * Every payload is built from named fields (constitution S2): adding a field to a source DTO
 * never reaches the feed by accident. Shapes: specs/019-newsfeed/contracts/api.md.
 */

type Person = { id: string; name: string; avatar: string | null };

export const personOf = (p: OrganizationOwnerResponse | undefined | null): Person | null =>
  p ? { id: p.id, name: p.name, avatar: p.avatar ?? null } : null;

export function userActor(p: OrganizationOwnerResponse | undefined | null): FeedActor | null {
  return p ? { kind: "user", id: p.id, name: p.name, avatar: p.avatar ?? null, verified: false } : null;
}

export type OrgForActor = OrganizationTrustFields & { id: string; name: string; logoUrl: string | null };

export function orgActor(org: OrgForActor | undefined | null, now: Date): FeedActor | null {
  return org
    ? { kind: "organization", id: org.id, name: org.name, avatar: org.logoUrl, verified: isOrganizationVerified(org, now) }
    : null;
}

/** Progress step of a report (data-model "Bước của thanh tiến trình"). */
export function reportStep(status: number | null): { step: 1 | 2 | 3 | 4; checking: boolean; rejected: boolean } {
  switch (status) {
    case REPORT_STATUS_PENDING_VERIFICATION:
    case REPORT_STATUS_IN_REVIEW:
      return { step: 1, checking: true, rejected: false };
    case REPORT_STATUS_REJECTED:
      return { step: 1, checking: false, rejected: true };
    case REPORT_STATUS_ACCEPTED:
      return { step: 2, checking: false, rejected: false };
    case GlobalStatus._STATUS_INPROCESS:
      return { step: 3, checking: false, rejected: false };
    case GlobalStatus._STATUS_COMPLETED:
      return { step: 4, checking: false, rejected: false };
    default:
      return { step: 1, checking: false, rejected: false };
  }
}

const votesOf = (v: ResourceVoteSummary | undefined) => ({
  upvoteCount: v?.upvoteCount ?? 0,
  downvoteCount: v?.downvoteCount ?? 0,
  myVote: v?.myVote ?? 0,
});

export function presentSos(s: SosSummary) {
  return {
    sosId: s.id,
    type: s.type,
    state: s.state,
    description: s.description,
    meetingPointName: s.meetingPointName,
    campaignId: s.campaignId,
    campaignTitle: s.campaignTitle,
    reporterRole: s.reporterRole,
    peopleNeeded: s.peopleNeeded,
    onTheWayCount: s.onTheWayCount,
    arrivedCount: s.arrivedCount,
    myResponse: s.myResponse,
    isMine: s.isMine,
    // Same rule as the detail's `canRespond`: not hazard, open or helping, not the reporter.
    canRespond: s.type !== "hazard" && (s.state === "open" || s.state === "helping") && !s.isMine && s.myResponse == null,
    // Null unless the viewer is on the SOS's team or an admin (`summaries` decides).
    phone: s.phone,
    reporter: s.reporter ? { id: s.reporter.id, name: s.reporter.name, avatar: s.reporter.avatar } : null,
  };
}

export function presentVote(
  v: FeedRoundView,
  meetingPoint: { name: string | null } | null,
  voters: Map<string, Person | null>,
  weightPreview: { weight: number; reason: string; distanceM: number | null } | null,
) {
  return {
    campaignId: v.campaignId,
    campaignTitle: v.campaignTitle,
    verificationId: v.verificationId,
    meetingPointId: v.meetingPointId,
    meetingPointName: meetingPoint?.name ?? null,
    windowEndsAt: v.windowEndsAt,
    pairs: v.pairs.map((p) => ({ reportId: p.reportId, title: p.title, beforeUrls: p.beforeUrls, afterUrls: p.afterUrls })),
    trashPoints: v.pairs.map((p) => ({ reportId: p.reportId, title: p.title })),
    upCount: v.upCount,
    downCount: v.downCount,
    votes: v.votes.map((x) => ({ user: voters.get(x.userId) ?? null, value: x.value, createdAt: x.createdAt })),
    myVote: v.myVote
      ? { value: v.myVote.value, note: v.myVote.note, photoUrl: v.myVote.photoUrl, flaggedReportIds: v.myVote.flaggedReportIds }
      : null,
    canVote: v.canVote,
    cannotVoteReason: v.cannotVoteReason,
    isReporter: v.isReporter,
    myWeightPreview: weightPreview,
  };
}

export function presentCampaign(
  c: {
    id: string;
    title: string;
    titleVi: string | null;
    titleEn: string | null;
    description: string | null;
    descriptionVi: string | null;
    descriptionEn: string | null;
    banner: string | null;
    status: number;
    organizationId: string;
    meetingPointCount: number;
    trashPointCount: number;
  },
  shifts: RegistrationOptionShift[],
  registrants: { count: number; sample: Person[] },
  votes: ResourceVoteSummary | undefined,
  saved: boolean,
  now: Date,
) {
  return {
    campaignId: c.id,
    title: c.title,
    titleVi: c.titleVi,
    titleEn: c.titleEn,
    description: c.description,
    descriptionVi: c.descriptionVi,
    descriptionEn: c.descriptionEn,
    banner: c.banner,
    status: c.status,
    organizationId: c.organizationId,
    meetingPointCount: c.meetingPointCount,
    trashPointCount: c.trashPointCount,
    registrants,
    shifts: shifts.map((s) => ({
      id: s.id,
      dayId: s.dayId,
      meetingPointId: s.meetingPointId,
      meetingPointName: s.meetingPointName,
      startAt: s.startAt,
      endAt: s.endAt,
      gatherAt: s.gatherAt,
      minVolunteers: s.minVolunteers,
      maxVolunteers: s.maxVolunteers,
      registeredCount: s.registeredCount,
      shortBy: s.shortBy,
      overMax: s.overMax,
      registeredByMe: s.registeredByMe,
      started: s.startAt.getTime() <= now.getTime(),
    })),
    votes: votesOf(votes),
    saved,
  };
}

export function presentReport(r: ReportDetailResponse, viewerId: string, liveCapture: boolean) {
  return {
    reportId: r.id,
    title: r.title,
    titleVi: r.titleVi ?? null,
    titleEn: r.titleEn ?? null,
    description: r.description ?? null,
    descriptionVi: r.descriptionVi ?? null,
    descriptionEn: r.descriptionEn ?? null,
    images: r.mediaFiles.filter((m) => m.url).map((m) => ({ url: m.url as string })),
    severityLevel: r.severityLevel,
    wasteTypes: r.wasteTypes,
    category: r.category,
    liveCapture,
    status: r.status,
    ...reportStep(r.status),
    votes: votesOf(r.votes),
    saved: r.saved === true,
    isMine: r.userId === viewerId,
  };
}

export function presentDone(
  c: { id: string; title: string; titleVi: string | null; titleEn: string | null },
  stats: {
    pairs: Array<{ reportId: string; beforeUrls: string[]; afterUrls: string[] }>;
    attendeeCount: number;
    wasteKg: number;
    cleanedCount: number;
    trashPointCount: number;
    attendeesSample: Person[];
  },
  myContribution: { attendedShifts: number; totalShifts: number; points: number } | null,
  thanks: { thanksCount: number; thankedByMe: boolean },
) {
  return {
    campaignId: c.id,
    title: c.title,
    titleVi: c.titleVi,
    titleEn: c.titleEn,
    pairs: stats.pairs.map((p) => ({ reportId: p.reportId, beforeUrls: p.beforeUrls, afterUrls: p.afterUrls })),
    attendeeCount: stats.attendeeCount,
    wasteKg: stats.wasteKg,
    cleanedCount: stats.cleanedCount,
    trashPointCount: stats.trashPointCount,
    attendeesSample: stats.attendeesSample,
    myContribution,
    thanksCount: thanks.thanksCount,
    thankedByMe: thanks.thankedByMe,
  };
}

/** A cell to check. Same card for every tier, so the payload never says how risky the cell is. */
export function presentRisk(s: { cellKey: string; version: string; latitude: number; longitude: number; distanceM: number }) {
  return { cellKey: s.cellKey, version: s.version, latitude: s.latitude, longitude: s.longitude, distanceM: s.distanceM };
}

export function presentMilestone(m: {
  reportId: string;
  reportTitle: string | null;
  points: number;
  threshold: number | null;
  expiresAt: Date | null;
}) {
  return {
    reportId: m.reportId,
    reportTitle: m.reportTitle,
    points: m.points,
    threshold: m.threshold,
    expiresAt: m.expiresAt,
  };
}
