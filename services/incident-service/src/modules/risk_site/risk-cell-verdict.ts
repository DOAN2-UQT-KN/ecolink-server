export type RiskVerdict = "yes" | "no";

/** What people found in one cell of one run. */
export type CellVerdictStatus = "has_trash" | "no_trash" | "disputed" | "unconfirmed";

export interface CellAnswer {
  verdict: RiskVerdict;
  observedAt: Date;
  /** Answerer → cell centre, null when they did not share their position. */
  distanceM: number | null;
}

export const VERDICT_RULES = {
  /** A "none" from farther than this (or from an unknown position) may not have seen the whole cell. */
  nearM: 300,
  /** Trash comes back: a "none" older than this says little about today. */
  freshDays: 30,
  /** Weight of "none" answers needed to call a cell clean: two good answers, or more weaker ones. */
  noTrashWeight: 2,
} as const;

/** 1 for a "none" given nearby and recently, 0.5 otherwise. */
export function noWeight(a: CellAnswer, now: Date): number {
  const near = a.distanceM != null && a.distanceM <= VERDICT_RULES.nearM;
  const fresh = now.getTime() - a.observedAt.getTime() <= VERDICT_RULES.freshDays * 86_400_000;
  return near && fresh ? 1 : 0.5;
}

/**
 * Status of a cell from its answers (one per person). A "there is trash" is a claim that the report
 * flow then checks, so one is enough; a "none" is weaker (the person may have missed it), so it takes
 * a weight of `noTrashWeight` and one "none" alone never makes a cell clean.
 */
export function resolveCellVerdict(answers: readonly CellAnswer[], now = new Date()): CellVerdictStatus {
  const yes = answers.filter((a) => a.verdict === "yes").length;
  const noW = answers.filter((a) => a.verdict === "no").reduce((sum, a) => sum + noWeight(a, now), 0);
  const cleanEnough = noW >= VERDICT_RULES.noTrashWeight;
  if (yes > 0) return cleanEnough ? "disputed" : "has_trash";
  return cleanEnough ? "no_trash" : "unconfirmed";
}
