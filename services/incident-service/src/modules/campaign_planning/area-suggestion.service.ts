import prisma from "../../config/prisma.client";
import { HttpError, HTTP_STATUS } from "../../constants/http-status";
import { campaignAccessService } from "../campaign/campaign-access.service";
import { campaignEligibilityService } from "../campaign/campaign-eligibility.service";
import { activeRiskThresholds } from "../risk_cell/risk-tier";
import { buildAreaSuggestions, type AreaSuggestion } from "./area-suggestion";
import { areaSuggestionRepository, type AreaQuery } from "./area-suggestion.repository";

/** Cell size used when no run is active (the model's grid). */
const DEFAULT_AREA_SIZE_M = 250;
/** Radius around a cell's centre that covers the whole cell when recording it. */
const CELL_LOOKUP_RADIUS_KM = 0.2;

export interface AreaSuggestionsResult {
  modelVersion: string | null;
  gridSizeM: number;
  radiusKm: number;
  areas: AreaSuggestion[];
}

async function activeRun() {
  return prisma.riskModelRun.findFirst({
    where: { isActive: true },
    select: { version: true, gridSizeM: true },
  });
}

async function suggest(args: {
  /** Whose operating areas count; null when the order does not matter. */
  organizationId: string | null;
  latitude: number;
  longitude: number;
  radiusKm: number;
  limit: number;
  campaignId: string | null;
}): Promise<AreaSuggestionsResult> {
  const [run, thresholds] = await Promise.all([activeRun(), activeRiskThresholds()]);
  const q: AreaQuery = {
    latitude: args.latitude,
    longitude: args.longitude,
    radiusM: args.radiusKm * 1000,
    gridSizeM: run?.gridSizeM ?? DEFAULT_AREA_SIZE_M,
    campaignId: args.campaignId,
  };
  const [reports, history] = await Promise.all([
    areaSuggestionRepository.freeReportsByArea(q),
    areaSuggestionRepository.historyByArea(q),
  ]);
  const risks =
    run && thresholds
      ? await areaSuggestionRepository.riskCells(q, run.version, thresholds.high, [
          ...reports.map((r) => r.cellKey),
          ...history.map((h) => h.cellKey),
        ])
      : [];
  const cellKeys = [...new Set([...reports, ...history, ...risks].map((c) => c.cellKey))];
  const operatingAreaCells =
    args.organizationId && cellKeys.length > 0
      ? await areaSuggestionRepository.cellsInOperatingAreas(args.organizationId, cellKeys)
      : [];
  const areas = buildAreaSuggestions({
    reports,
    risks,
    history,
    operatingAreaCells: new Set(operatingAreaCells),
    thresholds,
    origin: { latitude: args.latitude, longitude: args.longitude },
    radiusKm: args.radiusKm,
    now: new Date(),
    limit: args.limit,
  });
  return {
    modelVersion: run?.version ?? null,
    gridSizeM: q.gridSizeM,
    radiusKm: args.radiusKm,
    areas,
  };
}

export const areaSuggestionService = {
  /** Suggestions for a member allowed to create campaigns for the organization. */
  async list(
    userId: string,
    args: {
      organizationId: string;
      latitude: number;
      longitude: number;
      radiusKm: number;
      limit: number;
      campaignId: string | null;
    },
  ): Promise<AreaSuggestionsResult> {
    const eligibility = await campaignEligibilityService.get(userId, args.organizationId);
    if (eligibility.hidden) throw new HttpError(HTTP_STATUS.ORG_PERMISSION_DENIED);
    if (args.campaignId) {
      const campaign = await campaignAccessService.assertCanManage(args.campaignId, userId);
      if (campaign.organizationId !== args.organizationId) {
        throw new HttpError(HTTP_STATUS.CAMPAIGN_PERMISSION_DENIED);
      }
    }
    return suggest(args);
  },

  /**
   * Records that a campaign was built from a suggested area. The tier and action are computed
   * again here, never taken from the client; the first record of a cell is kept.
   */
  async record(userId: string, campaignId: string, cellKey: string): Promise<void> {
    await campaignAccessService.assertCanManage(campaignId, userId);
    const center = await areaSuggestionRepository.cellCenter(cellKey);
    const result = await suggest({
      ...center,
      organizationId: null,
      radiusKm: CELL_LOOKUP_RADIUS_KM,
      limit: Number.MAX_SAFE_INTEGER,
      campaignId,
    });
    if (Number(cellKey.split(":")[0]) !== result.gridSizeM) {
      throw new HttpError(HTTP_STATUS.VALIDATION_ERROR.withMessage("cell_key is not a cell of the active run"));
    }
    const area = result.areas.find((a) => a.cellKey === cellKey);
    if (!area) {
      throw new HttpError(HTTP_STATUS.NOT_FOUND.withMessage("This area is not a suggestion"));
    }
    await prisma.campaignAreaSuggestion.upsert({
      where: { campaignId_cellKey: { campaignId, cellKey } },
      create: {
        campaignId,
        cellKey,
        version: result.modelVersion,
        suggestedAction: area.suggestedAction,
        riskLevel: area.riskLevel,
      },
      update: {},
    });
  },
};
