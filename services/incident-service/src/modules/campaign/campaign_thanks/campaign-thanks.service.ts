import { CampaignStatus } from "@da2/constants";
import prisma from "../../../config/prisma.client";
import { HttpError, HTTP_STATUS } from "../../../constants/http-status";

export interface CampaignThanksState {
  thanksCount: number;
  thankedByMe: boolean;
}

/** "Cảm ơn đội dọn" (specs/019): one per user on a completed campaign, pressing again removes it. No points. */
export const campaignThanksService = {
  async thank(campaignId: string, userId: string): Promise<CampaignThanksState> {
    const campaign = await prisma.campaign.findFirst({
      where: { id: campaignId, deletedAt: null },
      select: { status: true },
    });
    if (!campaign) throw new HttpError(HTTP_STATUS.NOT_FOUND.withMessage("Campaign not found"));
    if (campaign.status !== CampaignStatus.COMPLETED) throw new HttpError(HTTP_STATUS.CAMPAIGN_THANKS_NOT_ALLOWED);
    await prisma.campaignThanks.upsert({
      where: { campaignId_userId: { campaignId, userId } },
      create: { campaignId, userId },
      update: {},
    });
    return this.state(campaignId, userId);
  },

  async unthank(campaignId: string, userId: string): Promise<CampaignThanksState> {
    const exists = await prisma.campaign.count({ where: { id: campaignId, deletedAt: null } });
    if (!exists) throw new HttpError(HTTP_STATUS.NOT_FOUND.withMessage("Campaign not found"));
    await prisma.campaignThanks.deleteMany({ where: { campaignId, userId } });
    return this.state(campaignId, userId);
  },

  async state(campaignId: string, userId: string): Promise<CampaignThanksState> {
    const [thanksCount, mine] = await Promise.all([
      prisma.campaignThanks.count({ where: { campaignId } }),
      prisma.campaignThanks.count({ where: { campaignId, userId } }),
    ]);
    return { thanksCount, thankedByMe: mine > 0 };
  },

  /** Counts and the viewer's thanks for a page of campaigns: two queries (S5). */
  async stateFor(campaignIds: string[], userId: string): Promise<Map<string, CampaignThanksState>> {
    const out = new Map<string, CampaignThanksState>();
    if (campaignIds.length === 0) return out;
    const [counts, mine] = await Promise.all([
      prisma.campaignThanks.groupBy({
        by: ["campaignId"],
        where: { campaignId: { in: campaignIds } },
        _count: { _all: true },
      }),
      prisma.campaignThanks.findMany({
        where: { campaignId: { in: campaignIds }, userId },
        select: { campaignId: true },
      }),
    ]);
    const countOf = new Map(counts.map((c) => [c.campaignId, c._count._all]));
    const mineSet = new Set(mine.map((m) => m.campaignId));
    for (const id of campaignIds) out.set(id, { thanksCount: countOf.get(id) ?? 0, thankedByMe: mineSet.has(id) });
    return out;
  },
};
