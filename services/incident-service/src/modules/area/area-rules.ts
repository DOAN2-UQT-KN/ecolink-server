export type AreaRisk = "high" | "medium" | "low" | "none";

export type AreaSuggestion =
  | "TRACK_PROGRESS"
  | "INVITE_ORGANIZATIONS"
  | "REQUEST_VERIFICATION"
  | "CLEAR_BACKLOG"
  | "NO_ACTION";

export const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;

/** Midnight in Vietnam (UTC+7 all year) on the 1st of a month; `month` from 0, overflow allowed. */
export const vietnamMonthStart = (year: number, month: number) =>
  new Date(Date.UTC(year, month, 1) - VIETNAM_OFFSET_MS);

/** Unhandled reports from which an area has a backlog. */
const BACKLOG = 10;

/** An area's risk from its forecast cells; integers, so exactly 20 % and 50 % fall on the upper side. */
export function areaRisk({ high, medium, total }: { high: number; medium: number; total: number }): AreaRisk {
  if (total === 0) return "none";
  if (high * 5 >= total) return "high";
  if ((high + medium) * 2 >= total) return "medium";
  return "low";
}

export function areaSuggestion(a: { risk: AreaRisk; unhandled: number; upcoming: number }): AreaSuggestion {
  if (a.upcoming > 0) return "TRACK_PROGRESS";
  if (a.risk === "high") return a.unhandled >= BACKLOG ? "INVITE_ORGANIZATIONS" : "REQUEST_VERIFICATION";
  return a.unhandled >= BACKLOG ? "CLEAR_BACKLOG" : "NO_ACTION";
}
