import { CampaignStatus } from "@da2/constants";
import prisma from "../../config/prisma.client";
import { GlobalStatus } from "../../constants/status.enum";
import { OutboxEventType } from "../../outbox/outbox.types";
import { campaignNameNotificationPayload } from "../campaign/campaign-i18n";
import { frontendBaseUrl } from "../organization/organization-contact-email-urls";
import { activeRiskThresholds, riskTier } from "../risk_cell/risk-tier";
import { daysBetween } from "./recontamination.logic";
import {
  RECONTAMINATION_KIND,
  highRiskCountByUser,
  highRiskDedupKey,
  notifyWindowDays,
  recurrenceDedupKey,
  recurrenceTargets,
} from "./recontamination-notify.logic";

/** The [Xem tình trạng] target: the "Tình trạng khu vực sau chiến dịch" section. */
const areaStatusUrl = (campaignId: string) => `${frontendBaseUrl()}/campaigns/${campaignId}#area-status`;

type CompletedCampaign = { id: string; title: string; titleVi?: string | null; titleEn?: string | null };

/** One WEBSITE_NOTIFICATION outbox row per user, so the unique dedup key is per user. */
async function emitPerUser(
  campaignId: string,
  rows: ReadonlyArray<{ userId: string; dedupKey: string; payload: Record<string, string> }>,
): Promise<void> {
  if (rows.length === 0) return;
  await prisma.outboxEvent.createMany({
    data: rows.map((r) => ({
      aggregateType: "campaign",
      aggregateId: campaignId,
      eventType: OutboxEventType.WEBSITE_NOTIFICATION,
      dedupKey: r.dedupKey,
      payload: { kind: RECONTAMINATION_KIND, userIds: [r.userId], payload: r.payload },
      status: GlobalStatus._STATUS_PENDING,
    })),
    skipDuplicates: true,
  });
}

/** Who really took part in these shifts (checked in, not excluded). */
async function attendeesOf(shiftIds: string[]): Promise<{ shiftId: string; userId: string }[]> {
  if (shiftIds.length === 0) return [];
  return prisma.campaignShiftAttendance.findMany({
    where: { shiftId: { in: shiftIds }, excludedAt: null },
    select: { shiftId: true, userId: true },
  });
}

/**
 * UC03 "Khu vực bạn từng dọn có nguy cơ tái ô nhiễm". Only writes outbox rows (never the campaign,
 * its cleanups or reports); dedup keys make every call safe to repeat.
 */
export const recontaminationNotifyService = {
  /**
   * Trigger (a): a report became verified. Its cell's cleaners (completed campaigns, cleanup within
   * the window, not cleaned again by another campaign since) hear once per (user, cell, cleanup).
   */
  async onReportVerified(reportId: string): Promise<void> {
    const report = await prisma.report.findUnique({
      where: { id: reportId },
      select: { gridKey: true, createdAt: true, isVerify: true, deletedAt: true },
    });
    if (!report?.gridKey || !report.isVerify || report.deletedAt) return;

    const cleanups = await prisma.gridCellCleanup.findMany({
      where: { cellKey: report.gridKey, cleanedAt: { lt: report.createdAt } },
      select: { id: true, campaignId: true, shiftId: true, cleanedAt: true },
    });
    const targets = recurrenceTargets(cleanups, report.createdAt, notifyWindowDays());
    if (targets.length === 0) return;

    const campaigns = await prisma.campaign.findMany({
      where: { id: { in: targets.map((t) => t.campaignId) }, deletedAt: null, status: CampaignStatus.COMPLETED },
      select: { id: true, title: true, titleVi: true, titleEn: true },
    });
    for (const campaign of campaigns) {
      const target = targets.find((t) => t.campaignId === campaign.id)!;
      const userIds = [...new Set((await attendeesOf(target.shiftIds)).map((a) => a.userId))];
      const payload = {
        campaignId: campaign.id,
        ...campaignNameNotificationPayload(campaign),
        reason: "recurrence",
        daysAfterCleanup: String(daysBetween(target.cleanedAt, report.createdAt)),
        campaignUrl: areaStatusUrl(campaign.id),
      };
      await emitPerUser(
        campaign.id,
        userIds.map((userId) => ({ userId, dedupKey: recurrenceDedupKey(target.cleanupId, userId), payload })),
      );
    }
  },

  /**
   * Trigger (b): the campaign was just completed. Call it after that transaction committed (it reads
   * the cleanups recorded there); it never throws, a notice must not undo or fail a completion.
   * Each attendee of a shift that cleaned a cell in the active run's high tier hears once, with how
   * many such cells they cleaned.
   */
  async onCampaignCompleted(campaign: CompletedCampaign): Promise<void> {
    try {
      await notifyHighRiskCleaners(campaign);
    } catch (err) {
      console.warn("[recontamination] failed to notify campaign completion", { campaignId: campaign.id, err });
    }
  },
};

async function notifyHighRiskCleaners(campaign: CompletedCampaign): Promise<void> {
  const thresholds = await activeRiskThresholds();
  if (!thresholds) return;
  const rows = await prisma.$queryRaw<{ cellKey: string; shiftId: string; risk: number }[]>`
    SELECT gc."cell_key" AS "cellKey", gc."shift_id" AS "shiftId", rc."risk" AS "risk"
    FROM "grid_cell_cleanups" gc
    JOIN "grid_cells" g ON g."cell_key" = gc."cell_key"
    JOIN "risk_model_runs" run ON run."version" = ${thresholds.version}
    JOIN "risk_cells" rc
      ON rc."version" = run."version"
     AND rc."cell_key" = grid_cell_key(g."center_lat", g."center_lng", run."grid_size_m")
    WHERE gc."campaign_id" = ${campaign.id}::uuid`;
  const high = rows.filter((r) => riskTier(r.risk, thresholds) === "high");
  if (high.length === 0) return;

  const counts = highRiskCountByUser(high, await attendeesOf([...new Set(high.map((r) => r.shiftId))]));
  const base = {
    campaignId: campaign.id,
    ...campaignNameNotificationPayload(campaign),
    reason: "high_risk",
    campaignUrl: areaStatusUrl(campaign.id),
  };
  await emitPerUser(
    campaign.id,
    [...counts].map(([userId, n]) => ({
      userId,
      dedupKey: highRiskDedupKey(campaign.id, userId),
      payload: { ...base, highRiskCells: String(n) },
    })),
  );
}
