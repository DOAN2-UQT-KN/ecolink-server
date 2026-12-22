import {
  highRiskCountByUser,
  highRiskDedupKey,
  notifyWindowDays,
  recurrenceDedupKey,
  recurrenceTargets,
} from "../recontamination-notify.logic";

const day = (d: number) => new Date(Date.UTC(2026, 10, 1) + d * 86400000);
const cleanup = (id: string, campaignId: string, d: number, shiftId = `s-${id}`) => ({
  id,
  campaignId,
  shiftId,
  cleanedAt: day(d),
});

describe("recurrenceTargets", () => {
  it("takes the campaign's latest cleanup of the cell and all its shifts there", () => {
    const targets = recurrenceTargets([cleanup("c1", "A", 0), cleanup("c2", "A", 1)], day(10), 90);
    expect(targets).toEqual([{ campaignId: "A", cleanupId: "c2", cleanedAt: day(1), shiftIds: ["s-c1", "s-c2"] }]);
  });

  it("ignores cleanups older than the window or after the report", () => {
    expect(recurrenceTargets([cleanup("c1", "A", 0)], day(91), 90)).toEqual([]);
    expect(recurrenceTargets([cleanup("c1", "A", 0)], day(90), 90)).toHaveLength(1);
    expect(recurrenceTargets([cleanup("c1", "A", 5)], day(3), 90)).toEqual([]);
  });

  it("stops at a later cleanup by another campaign", () => {
    const targets = recurrenceTargets([cleanup("c1", "A", 0), cleanup("c2", "B", 5)], day(10), 90);
    expect(targets.map((t) => t.campaignId)).toEqual(["B"]);
  });
});

describe("highRiskCountByUser", () => {
  it("counts distinct high-risk cells per attendee", () => {
    const counts = highRiskCountByUser(
      [
        { cellKey: "x", shiftId: "s1" },
        { cellKey: "x", shiftId: "s2" },
        { cellKey: "y", shiftId: "s2" },
      ],
      [
        { shiftId: "s1", userId: "u1" },
        { shiftId: "s2", userId: "u1" },
        { shiftId: "s2", userId: "u2" },
        { shiftId: "s3", userId: "u3" },
      ],
    );
    expect(Object.fromEntries(counts)).toEqual({ u1: 2, u2: 2 });
  });
});

describe("dedup keys and window", () => {
  it("keeps the two triggers apart", () => {
    expect(recurrenceDedupKey("c1", "u1")).toBe("CAMPAIGN_RECONTAMINATION_RISK:recurrence:c1:u1");
    expect(highRiskDedupKey("A", "u1")).toBe("CAMPAIGN_RECONTAMINATION_RISK:high_risk:A:u1");
  });

  it("defaults to 90 days", () => {
    const old = process.env.RECONTAMINATION_NOTIFY_DAYS;
    delete process.env.RECONTAMINATION_NOTIFY_DAYS;
    expect(notifyWindowDays()).toBe(90);
    process.env.RECONTAMINATION_NOTIFY_DAYS = "30";
    expect(notifyWindowDays()).toBe(30);
    process.env.RECONTAMINATION_NOTIFY_DAYS = old;
  });
});
