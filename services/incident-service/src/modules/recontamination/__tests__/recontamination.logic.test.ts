import {
  daysBetween,
  median,
  riskTier,
  sortCells,
  summarize,
  toCell,
  topPercent,
  type RecontaminationRow,
} from "../recontamination.logic";

const CUTOFFS = { p50: 0.29, p90: 0.92 };
const cleanedAt = new Date("2026-11-01T10:00:00Z");

function row(over: Partial<RecontaminationRow> = {}): RecontaminationRow {
  return {
    cellKey: "100:1:1",
    centerLat: 10.77,
    centerLng: 106.7,
    cleanedAt,
    outcome: "cleaned",
    recleanedAt: null,
    recurrenceCount: 0,
    firstRecurrenceAt: null,
    riskCellKey: "250:1:1",
    riskScore: 0.5,
    riskHigherShare: 0.3,
    ...over,
  };
}

describe("median", () => {
  it("is null for no values", () => expect(median([])).toBeNull());
  it("takes the middle of an odd count", () => expect(median([9, 1, 4])).toBe(4));
  it("averages the two middles of an even count", () => expect(median([1, 4, 10, 2])).toBe(3));
});

describe("daysBetween", () => {
  it("rounds to one decimal", () => {
    expect(daysBetween(cleanedAt, new Date("2026-11-04T22:00:00Z"))).toBe(3.5);
  });
});

describe("riskTier / topPercent", () => {
  it("places a score by the run's p50 / p90", () => {
    expect(riskTier(0.95, CUTOFFS)).toBe("high");
    expect(riskTier(0.92, CUTOFFS)).toBe("high");
    expect(riskTier(0.5, CUTOFFS)).toBe("medium");
    expect(riskTier(0.1, CUTOFFS)).toBe("low");
  });

  it("never shows top 0 %", () => {
    expect(topPercent(0)).toBe(1);
    expect(topPercent(0.061)).toBe(7);
    expect(topPercent(1)).toBe(100);
  });
});

describe("toCell", () => {
  it("computes the days to the first recurrence", () => {
    const cell = toCell(row({ recurrenceCount: 2, firstRecurrenceAt: new Date("2026-11-11T10:00:00Z") }), CUTOFFS);
    expect(cell.daysToFirstRecurrence).toBe(10);
  });

  it("has no risk without an active run or a scored cell", () => {
    expect(toCell(row(), null).risk).toBeNull();
    expect(toCell(row({ riskCellKey: null, riskScore: null, riskHigherShare: null }), CUTOFFS).risk).toBeNull();
  });
});

describe("summarize / sortCells", () => {
  const cells = [
    toCell(row({ cellKey: "a", riskScore: 0.95, riskHigherShare: 0.02 }), CUTOFFS),
    toCell(row({ cellKey: "b", recurrenceCount: 1, firstRecurrenceAt: new Date("2026-11-21T10:00:00Z") }), CUTOFFS),
    toCell(row({ cellKey: "c", recurrenceCount: 3, firstRecurrenceAt: new Date("2026-11-03T10:00:00Z") }), CUTOFFS),
    toCell(row({ cellKey: "d", riskScore: 0.1, riskHigherShare: 0.9 }), CUTOFFS),
  ];

  it("counts cleaned, recurring and high-risk cells and the median delay", () => {
    expect(summarize(cells)).toEqual({
      cellsCleaned: 4,
      cellsWithRecurrence: 2,
      highRiskCells: 1,
      medianDaysToFirstRecurrence: 11,
    });
  });

  it("has no median when nothing came back", () => {
    expect(summarize([cells[0]]).medianDaysToFirstRecurrence).toBeNull();
  });

  it("lists cells that came back first (soonest first), then by risk", () => {
    expect(sortCells(cells).map((c) => c.cellKey)).toEqual(["c", "b", "a", "d"]);
  });
});
