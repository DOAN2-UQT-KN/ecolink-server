import { haversineKm } from "../campaign/campaign-submit-validation";
import { riskTier, type RiskThresholds, type RiskTier } from "../risk_cell/risk-tier";

/**
 * UC02: which area an organization should clean first. An area is one cell of the active
 * dumpsite-risk run (250 m). Pure, so the rules below are unit-tested without a database.
 */

export const SuggestedAction = {
  /** Free waste points and a high risk: organize a campaign here first. */
  PRIORITIZE_CAMPAIGN: "PRIORITIZE_CAMPAIGN",
  /** Free waste points, risk not high: clean the points that exist. */
  HANDLE_EXISTING: "HANDLE_EXISTING",
  /** Cleaned recently, nothing reported since, high risk: watch for trash coming back. */
  MONITOR_RECONTAMINATION: "MONITOR_RECONTAMINATION",
  /** Nothing reported, high risk: ask the community to check. The AI never creates a waste point. */
  INVITE_VERIFICATION: "INVITE_VERIFICATION",
  KEEP_MONITORING: "KEEP_MONITORING",
} as const;
export type SuggestedActionValue = (typeof SuggestedAction)[keyof typeof SuggestedAction];

/** "Vừa dọn": a cleanup this recent still counts when nothing has been reported since. */
export const RECENTLY_CLEANED_DAYS = 30;
/** Waiting time stops adding to the score after this many days. */
const WAIT_CAP_DAYS = 60;
/** Unknown severity counts as the middle of 1..5. */
const DEFAULT_SEVERITY = 3;
/** Points per severity level. */
const SEVERITY_WEIGHT = 2;
const COUNT_WEIGHT = 1.5;
const WAIT_WEIGHT = 2;
const DISTANCE_WEIGHT = 1;
/** Risk only ever adds, and high + the whole distance term (0.9 + 1) stays below one severity level. */
const RISK_BONUS: Record<RiskTier, number> = { high: 0.9, medium: 0.45, low: 0 };
/** A place in an operating area of the organization gains as much as one severity level. */
const OPERATING_AREA_BONUS = 2;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Free reports (approved, not held by another campaign) of one area. */
export interface ReportAreaRow {
  cellKey: string;
  reportCount: number;
  maxSeverity: number | null;
  /** Approval (or creation) time of the report waiting longest. */
  waitingSince: Date;
  reportIds: string[];
  /** Centroid of the free reports: where a meeting point should go. */
  centerLat: number;
  centerLng: number;
}

export interface RiskCellRow {
  cellKey: string;
  risk: number;
  centerLat: number;
  centerLng: number;
}

/** 100 m grid_cells grouped into the area. */
export interface GridHistoryRow {
  cellKey: string;
  lastCleanedAt: Date | null;
  submittedCount: number;
  cleanupCount: number;
  centerLat: number;
  centerLng: number;
}

export interface AreaSuggestion {
  cellKey: string;
  centerLat: number;
  centerLng: number;
  distanceKm: number;
  riskLevel: RiskTier | null;
  freeReportCount: number;
  maxSeverity: number | null;
  waitingSince: Date | null;
  reportIds: string[];
  lastCleanedAt: Date | null;
  suggestedAction: SuggestedActionValue;
  /** The cell's centre lies in an operating area of the organization. */
  inOperatingArea: boolean;
  score: number;
}

export function suggestAction(args: {
  freeReportCount: number;
  riskLevel: RiskTier | null;
  lastCleanedAt: Date | null;
  now: Date;
}): SuggestedActionValue {
  const high = args.riskLevel === "high";
  if (args.freeReportCount > 0) {
    return high ? SuggestedAction.PRIORITIZE_CAMPAIGN : SuggestedAction.HANDLE_EXISTING;
  }
  if (!high) return SuggestedAction.KEEP_MONITORING;
  const recentlyCleaned =
    args.lastCleanedAt != null &&
    args.now.getTime() - args.lastCleanedAt.getTime() <= RECENTLY_CLEANED_DAYS * DAY_MS;
  return recentlyCleaned
    ? SuggestedAction.MONITOR_RECONTAMINATION
    : SuggestedAction.INVITE_VERIFICATION;
}

/**
 * Score of an area with free reports. Severity leads; count, waiting time and distance refine it;
 * risk is a small bonus that never subtracts, so a low (or missing) forecast can never push a
 * serious existing dumpsite below a milder one. An operating area counts as one severity level.
 */
export function scoreArea(args: {
  maxSeverity: number | null;
  freeReportCount: number;
  waitingDays: number;
  distanceKm: number;
  radiusKm: number;
  riskLevel: RiskTier | null;
  inOperatingArea: boolean;
}): number {
  const severity = args.maxSeverity ?? DEFAULT_SEVERITY;
  const wait = Math.min(Math.max(args.waitingDays, 0), WAIT_CAP_DAYS) / WAIT_CAP_DAYS;
  const distance = args.radiusKm > 0 ? Math.min(args.distanceKm / args.radiusKm, 1) : 0;
  return (
    SEVERITY_WEIGHT * severity +
    COUNT_WEIGHT * Math.log2(1 + args.freeReportCount) +
    WAIT_WEIGHT * wait -
    DISTANCE_WEIGHT * distance +
    (args.riskLevel ? RISK_BONUS[args.riskLevel] : 0) +
    (args.inOperatingArea ? OPERATING_AREA_BONUS : 0)
  );
}

const TIER_ORDER: Record<RiskTier, number> = { high: 2, medium: 1, low: 0 };

export function buildAreaSuggestions(args: {
  reports: ReportAreaRow[];
  risks: RiskCellRow[];
  history: GridHistoryRow[];
  /** Keys of the cells in the organization's operating areas. */
  operatingAreaCells: Set<string>;
  thresholds: Pick<RiskThresholds, "high" | "medium"> | null;
  origin: { latitude: number; longitude: number };
  radiusKm: number;
  now: Date;
  limit: number;
}): AreaSuggestion[] {
  const reports = new Map(args.reports.map((r) => [r.cellKey, r]));
  const risks = new Map(args.risks.map((r) => [r.cellKey, r]));
  const history = new Map(args.history.map((h) => [h.cellKey, h]));
  const keys = new Set([...reports.keys(), ...risks.keys(), ...history.keys()]);

  const areas: AreaSuggestion[] = [];
  for (const cellKey of keys) {
    const rep = reports.get(cellKey);
    const risk = risks.get(cellKey);
    const hist = history.get(cellKey);
    const riskLevel = risk && args.thresholds ? riskTier(risk.risk, args.thresholds) : null;
    const freeReportCount = rep?.reportCount ?? 0;
    const lastCleanedAt = hist?.lastCleanedAt ?? null;
    const suggestedAction = suggestAction({ freeReportCount, riskLevel, lastCleanedAt, now: args.now });
    // A risky cell with no reports and no history is listed only when the risk is high.
    if (!rep && !hist && riskLevel !== "high") continue;

    const inOperatingArea = args.operatingAreaCells.has(cellKey);
    const center = rep ?? risk ?? hist!;
    const distanceKm = haversineKm(args.origin, {
      latitude: center.centerLat,
      longitude: center.centerLng,
    });
    const score = rep
      ? scoreArea({
          maxSeverity: rep.maxSeverity,
          freeReportCount,
          waitingDays: (args.now.getTime() - rep.waitingSince.getTime()) / DAY_MS,
          distanceKm,
          radiusKm: args.radiusKm,
          riskLevel,
          inOperatingArea,
        })
      : 0;
    areas.push({
      cellKey,
      centerLat: center.centerLat,
      centerLng: center.centerLng,
      distanceKm: Math.round(distanceKm * 100) / 100,
      riskLevel,
      freeReportCount,
      maxSeverity: rep?.maxSeverity ?? null,
      waitingSince: rep?.waitingSince ?? null,
      reportIds: rep?.reportIds ?? [],
      lastCleanedAt,
      suggestedAction,
      inOperatingArea,
      score: Math.round(score * 100) / 100,
    });
  }

  // Areas the organization can clean come first; the rest by forecast, operating area, then distance.
  areas.sort((a, b) => {
    const tierA = a.freeReportCount > 0 ? 1 : 0;
    const tierB = b.freeReportCount > 0 ? 1 : 0;
    if (tierA !== tierB) return tierB - tierA;
    if (tierA === 1 && a.score !== b.score) return b.score - a.score;
    const riskA = a.riskLevel ? TIER_ORDER[a.riskLevel] : -1;
    const riskB = b.riskLevel ? TIER_ORDER[b.riskLevel] : -1;
    if (riskA !== riskB) return riskB - riskA;
    if (a.inOperatingArea !== b.inOperatingArea) return a.inOperatingArea ? -1 : 1;
    return a.distanceKm - b.distanceKm;
  });
  return areas.slice(0, args.limit);
}
