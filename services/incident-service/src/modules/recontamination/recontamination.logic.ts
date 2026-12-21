import { riskTier, type RiskThresholds, type RiskTier } from "../risk_cell/risk-tier";

/**
 * UC03 – re-contamination after a campaign: pure parts (no DB), so they are unit-tested.
 *
 * `risk` from the dumpsite-risk model is a relative score, not a probability: the public view only
 * names its tier (shared risk-tier helper); the raw score is for admins.
 */

/** One cleaned cell as the SQL returns it. */
export interface RecontaminationRow {
  cellKey: string;
  centerLat: number;
  centerLng: number;
  cleanedAt: Date;
  outcome: string;
  /** Reports of the cell handled by the campaign (sum over its shifts there). */
  reportsHandled: number;
  recleanedAt: Date | null;
  recurrenceCount: number;
  firstRecurrenceAt: Date | null;
  riskCellKey: string | null;
  riskScore: number | null;
}

export interface CellRisk {
  tier: RiskTier;
  /** Admins only: the model cell and its raw relative score. */
  cellKey?: string;
  score?: number;
}

export interface RecontaminationCell {
  cellKey: string;
  centerLat: number;
  centerLng: number;
  cleanedAt: Date;
  outcome: string;
  reportsHandled: number;
  recleanedAt: Date | null;
  recurrenceCount: number;
  firstRecurrenceAt: Date | null;
  daysToFirstRecurrence: number | null;
  risk: CellRisk | null;
}

export interface RecontaminationSummary {
  cellsCleaned: number;
  /** "Điểm rác đã xử lý": sum of grid_cell_cleanups.report_count. */
  reportsHandled: number;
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

/** Full cell (risk with its raw score); `publicCell` strips the score for non-admins. */
export function toCell(row: RecontaminationRow, thresholds: RiskThresholds | null): RecontaminationCell {
  const risk =
    thresholds && row.riskCellKey && row.riskScore !== null
      ? { tier: riskTier(row.riskScore, thresholds), cellKey: row.riskCellKey, score: row.riskScore }
      : null;
  return {
    cellKey: row.cellKey,
    centerLat: row.centerLat,
    centerLng: row.centerLng,
    cleanedAt: row.cleanedAt,
    outcome: row.outcome,
    reportsHandled: row.reportsHandled,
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
    reportsHandled: cells.reduce((sum, c) => sum + c.reportsHandled, 0),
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

export function publicCell(cell: RecontaminationCell): RecontaminationCell {
  return { ...cell, risk: cell.risk ? { tier: cell.risk.tier } : null };
}
