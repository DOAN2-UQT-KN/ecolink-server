import { CampaignStatus } from "@da2/constants";
import prisma from "../../config/prisma.client";
import { HttpError, HTTP_STATUS } from "../../constants/http-status";
import { activeRiskThresholds } from "../risk_cell/risk-tier";
import {
  publicCell,
  sortCells,
  summarize,
  toCell,
  type RecontaminationCell,
  type RecontaminationRow,
  type RecontaminationSummary,
} from "./recontamination.logic";

export interface CampaignRecontamination {
  campaignId: string;
  /** The risk run the scores come from; null when no run is active. */
  riskModelVersion: string | null;
  summary: RecontaminationSummary;
  cells: RecontaminationCell[];
}

/**
 * UC03: does trash come back where a completed campaign cleaned? Read-only: it never writes to the
 * campaign, its cleanups or reports, and is separate from the 72 h result verification.
 */
export const recontaminationService = {
  /** `withScores`: admins also get each cell's raw model score. */
  async forCampaign(campaignId: string, { withScores = false } = {}): Promise<CampaignRecontamination> {
    const campaign = await prisma.campaign.findFirst({
      where: { id: campaignId, deletedAt: null },
      select: { status: true },
    });
    if (!campaign) throw new HttpError(HTTP_STATUS.NOT_FOUND.withMessage("Campaign not found"));
    if (campaign.status !== CampaignStatus.COMPLETED) {
      throw new HttpError(HTTP_STATUS.CONFLICT.withMessage("Only a completed campaign has an after-cleanup status"));
    }

    const [rows, thresholds] = await Promise.all([cellRows(campaignId), activeRiskThresholds()]);
    const cells = sortCells(rows.map((r) => toCell(r, thresholds)));
    return {
      campaignId,
      riskModelVersion: thresholds?.version ?? null,
      summary: summarize(cells),
      cells: withScores ? cells : cells.map(publicCell),
    };
  },
};

/**
 * One row per cell the campaign cleaned (latest of its shifts there). Recurrences are verified,
 * non-deleted reports of the cell created after that cleanup and before the next cleanup of the cell
 * by another campaign (from then on they belong to that campaign). The risk is the active run's cell
 * holding the 100 m cell's centre.
 */
async function cellRows(campaignId: string): Promise<RecontaminationRow[]> {
  return prisma.$queryRaw<RecontaminationRow[]>`
    WITH c AS (
      SELECT "cell_key",
             max("cleaned_at") AS cleaned_at,
             (array_agg("outcome" ORDER BY "cleaned_at" DESC))[1] AS outcome,
             sum("report_count")::int AS reports_handled
      FROM "grid_cell_cleanups"
      WHERE "campaign_id" = ${campaignId}::uuid
      GROUP BY "cell_key"
    ),
    run AS (
      SELECT "version", "grid_size_m" FROM "risk_model_runs" WHERE "is_active" LIMIT 1
    )
    SELECT c."cell_key"            AS "cellKey",
           g."center_lat"          AS "centerLat",
           g."center_lng"          AS "centerLng",
           c.cleaned_at            AS "cleanedAt",
           c.outcome               AS "outcome",
           c.reports_handled       AS "reportsHandled",
           nx.cleaned_at           AS "recleanedAt",
           rec.cnt                 AS "recurrenceCount",
           rec.first_at            AS "firstRecurrenceAt",
           rc."cell_key"           AS "riskCellKey",
           rc."risk"               AS "riskScore"
    FROM c
    JOIN "grid_cells" g ON g."cell_key" = c."cell_key"
    LEFT JOIN LATERAL (
      SELECT min(n."cleaned_at") AS cleaned_at
      FROM "grid_cell_cleanups" n
      WHERE n."cell_key" = c."cell_key"
        AND n."campaign_id" <> ${campaignId}::uuid
        AND n."cleaned_at" > c.cleaned_at
    ) nx ON true
    LEFT JOIN LATERAL (
      SELECT count(*)::int AS cnt, min(r."created_at") AS first_at
      FROM "reports" r
      WHERE r."grid_key" = c."cell_key"
        AND r."is_verify"
        AND r."deleted_at" IS NULL
        AND r."created_at" > c.cleaned_at
        AND (nx.cleaned_at IS NULL OR r."created_at" < nx.cleaned_at)
    ) rec ON true
    LEFT JOIN run ON true
    LEFT JOIN "risk_cells" rc
      ON rc."version" = run."version"
     AND rc."cell_key" = grid_cell_key(g."center_lat", g."center_lng", run."grid_size_m")`;
}
