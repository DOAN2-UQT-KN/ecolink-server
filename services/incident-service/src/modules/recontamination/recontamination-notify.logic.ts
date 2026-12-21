/**
 * UC03 notification "Khu vực bạn từng dọn có nguy cơ tái ô nhiễm": pure parts (no DB).
 */

export const RECONTAMINATION_KIND = "CAMPAIGN_RECONTAMINATION_RISK";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Days after a cleanup during which a verified report in the cell notifies its cleaners. */
export function notifyWindowDays(): number {
  const n = Number(process.env.RECONTAMINATION_NOTIFY_DAYS);
  return Number.isFinite(n) && n > 0 ? n : 90;
}

export interface CleanupRef {
  id: string;
  campaignId: string;
  shiftId: string;
  cleanedAt: Date;
}

export interface RecurrenceTarget {
  campaignId: string;
  /** The campaign's latest cleanup of the cell: the anchor of the dedup key. */
  cleanupId: string;
  cleanedAt: Date;
  /** Every shift of the campaign that cleaned the cell: their attendees are told. */
  shiftIds: string[];
}

/**
 * Campaigns whose cleaning of a cell a new verified report (created at `reportAt`) falls back on:
 * per campaign its latest cleanup of the cell before the report, within `windowDays`, and with no
 * other campaign cleaning the cell in between (from then on the trash belongs to that campaign).
 * Same window rule as the after-campaign view.
 */
export function recurrenceTargets(
  cleanups: readonly CleanupRef[],
  reportAt: Date,
  windowDays: number,
): RecurrenceTarget[] {
  const before = cleanups.filter((c) => c.cleanedAt < reportAt);
  const byCampaign = new Map<string, CleanupRef[]>();
  for (const c of before) byCampaign.set(c.campaignId, [...(byCampaign.get(c.campaignId) ?? []), c]);

  const out: RecurrenceTarget[] = [];
  for (const [campaignId, own] of byCampaign) {
    const latest = own.reduce((a, b) => (b.cleanedAt > a.cleanedAt ? b : a));
    if (reportAt.getTime() - latest.cleanedAt.getTime() > windowDays * DAY_MS) continue;
    const recleaned = before.some((c) => c.campaignId !== campaignId && c.cleanedAt > latest.cleanedAt);
    if (recleaned) continue;
    out.push({
      campaignId,
      cleanupId: latest.id,
      cleanedAt: latest.cleanedAt,
      shiftIds: [...new Set(own.map((c) => c.shiftId))],
    });
  }
  return out;
}

export const recurrenceDedupKey = (cleanupId: string, userId: string) =>
  `${RECONTAMINATION_KIND}:recurrence:${cleanupId}:${userId}`;

export const highRiskDedupKey = (campaignId: string, userId: string) =>
  `${RECONTAMINATION_KIND}:high_risk:${campaignId}:${userId}`;

/**
 * Per attendee, how many of the campaign's high-risk cells they cleaned (one notice per person and
 * campaign, not per cell).
 */
export function highRiskCountByUser(
  highRiskCellShifts: ReadonlyArray<{ cellKey: string; shiftId: string }>,
  attendance: ReadonlyArray<{ shiftId: string; userId: string }>,
): Map<string, number> {
  const usersOfShift = new Map<string, string[]>();
  for (const a of attendance) usersOfShift.set(a.shiftId, [...(usersOfShift.get(a.shiftId) ?? []), a.userId]);
  const cellsOfUser = new Map<string, Set<string>>();
  for (const { cellKey, shiftId } of highRiskCellShifts) {
    for (const userId of usersOfShift.get(shiftId) ?? []) {
      cellsOfUser.set(userId, (cellsOfUser.get(userId) ?? new Set()).add(cellKey));
    }
  }
  return new Map([...cellsOfUser].map(([userId, cells]) => [userId, cells.size]));
}
