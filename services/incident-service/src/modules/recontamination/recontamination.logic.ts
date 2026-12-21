/**
 * UC03 – re-contamination after a campaign: pure parts (no DB), so they are unit-tested.
 *
 * `risk` from the dumpsite-risk model is a relative score (0..1), not a probability, and the model
 * has no absolute threshold. A cell is therefore placed by its rank inside the active run.
 */

export type RiskTier = "high" | "medium" | "low";

/** Score cut-offs of the active run: p90 and above is "high", p50 and above "medium". */
export interface RiskCutoffs {
  p50: number;
  p90: number;
}

/** One cleaned cell as the SQL returns it. */
export interface RecontaminationRow {
  cellKey: string;
  centerLat: number;
  centerLng: number;
  cleanedAt: Date;
  outcome: string;
  recleanedAt: Date | null;
  recurrenceCount: number;
  firstRecurrenceAt: Date | null;
  riskCellKey: string | null;
  riskScore: number | null;
  /** Share of the run's cells scoring strictly higher, 0..1. */
  riskHigherShare: number | null;
}

export interface CellRisk {
  cellKey: string;
  score: number;
  tier: RiskTier;
  /** "Top N %" of the run's cells (1..100), a rank, not a probability. */
  topPercent: number;
}

export interface RecontaminationCell {
  cellKey: string;
  centerLat: number;
  centerLng: number;
  cleanedAt: Date;
  outcome: string;
  recleanedAt: Date | null;
  recurrenceCount: number;
  firstRecurrenceAt: Date | null;
  daysToFirstRecurrence: number | null;
  risk: CellRisk | null;
}

export interface RecontaminationSummary {
  cellsCleaned: number;
  cellsWithRecurrence: number;
  highRiskCells: number;
  medianDaysToFirstRecurrence: number | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Days from `from` to `to`, one decimal. */
export function daysBetween(from: Date, to: Date): number {
  return Math.round(((to.getTime() - from.getTime()) / DAY_MS) * 10) / 10;
}

/** Median of the values, null when empty. */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const value = sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return Math.round(value * 10) / 10;
}

export function riskTier(score: number, cutoffs: RiskCutoffs): RiskTier {
  if (score >= cutoffs.p90) return "high";
  if (score >= cutoffs.p50) return "medium";
  return "low";
}

/** Rank shown as "top N %": the best cell is top 1 %, never 0. */
export function topPercent(higherShare: number): number {
  return Math.min(100, Math.max(1, Math.ceil(higherShare * 100)));
}

export function toCell(row: RecontaminationRow, cutoffs: RiskCutoffs | null): RecontaminationCell {
  const risk =
    cutoffs && row.riskCellKey && row.riskScore !== null && row.riskHigherShare !== null
      ? {
          cellKey: row.riskCellKey,
          score: row.riskScore,
          tier: riskTier(row.riskScore, cutoffs),
          topPercent: topPercent(row.riskHigherShare),
        }
      : null;
  return {
    cellKey: row.cellKey,
    centerLat: row.centerLat,
    centerLng: row.centerLng,
    cleanedAt: row.cleanedAt,
    outcome: row.outcome,
    recleanedAt: row.recleanedAt,
    recurrenceCount: row.recurrenceCount,
    firstRecurrenceAt: row.firstRecurrenceAt,
    daysToFirstRecurrence: row.firstRecurrenceAt ? daysBetween(row.cleanedAt, row.firstRecurrenceAt) : null,
    risk,
  };
}

export function summarize(cells: readonly RecontaminationCell[]): RecontaminationSummary {
  const days = cells.flatMap((c) => (c.daysToFirstRecurrence === null ? [] : [c.daysToFirstRecurrence]));
  return {
    cellsCleaned: cells.length,
    cellsWithRecurrence: cells.filter((c) => c.recurrenceCount > 0).length,
    highRiskCells: cells.filter((c) => c.risk?.tier === "high").length,
    medianDaysToFirstRecurrence: median(days),
  };
}

/** Cells that came back first (soonest first), then the riskiest. */
export function sortCells(cells: RecontaminationCell[]): RecontaminationCell[] {
  return [...cells].sort((a, b) => {
    const da = a.daysToFirstRecurrence ?? Infinity;
    const db = b.daysToFirstRecurrence ?? Infinity;
    if (da !== db) return da - db;
    return (b.risk?.score ?? -1) - (a.risk?.score ?? -1);
  });
}
