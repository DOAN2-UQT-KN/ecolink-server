import {
  daysBetween,
  median,
  publicCell,
  sortCells,
  summarize,
  toCell,
  type RecontaminationRow,
} from "../recontamination.logic";

const CUTOFFS = { version: "v", medium: 0.29, high: 0.92 };
const cleanedAt = new Date("2026-11-01T10:00:00Z");

function row(over: Partial<RecontaminationRow> = {}): RecontaminationRow {
  return {
    cellKey: "100:1:1",
    centerLat: 10.77,
    centerLng: 106.7,
    cleanedAt,
    outcome: "cleaned",
    reportsHandled: 2,
    recleanedAt: null,
    recurrenceCount: 0,
    firstRecurrenceAt: null,
    riskCellKey: "250:1:1",
    riskScore: 0.5,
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

describe("risk of a cell", () => {
  it("names the tier by the shared thresholds", () => {
    expect(toCell(row({ riskScore: 0.92 }), CUTOFFS).risk?.tier).toBe("high");
    expect(toCell(row({ riskScore: 0.5 }), CUTOFFS).risk?.tier).toBe("medium");
    expect(toCell(row({ riskScore: 0.1 }), CUTOFFS).risk?.tier).toBe("low");
  });

  it("shows only the tier publicly; the raw score stays for admins", () => {
    const full = toCell(row({ riskScore: 0.95 }), CUTOFFS);
    expect(full.risk).toEqual({ tier: "high", cellKey: "250:1:1", score: 0.95 });
    expect(publicCell(full).risk).toEqual({ tier: "high" });
  });
});

describe("toCell", () => {
  it("computes the days to the first recurrence", () => {
    const cell = toCell(row({ recurrenceCount: 2, firstRecurrenceAt: new Date("2026-11-11T10:00:00Z") }), CUTOFFS);
    expect(cell.daysToFirstRecurrence).toBe(10);
  });

  it("has no risk without an active run or a scored cell", () => {
    expect(toCell(row(), null).risk).toBeNull();
    expect(toCell(row({ riskCellKey: null, riskScore: null }), CUTOFFS).risk).toBeNull();
  });
});

describe("summarize / sortCells", () => {
  const cells = [
    toCell(row({ cellKey: "a", riskScore: 0.95 }), CUTOFFS),
    toCell(row({ cellKey: "b", recurrenceCount: 1, firstRecurrenceAt: new Date("2026-11-21T10:00:00Z") }), CUTOFFS),
    toCell(row({ cellKey: "c", recurrenceCount: 3, firstRecurrenceAt: new Date("2026-11-03T10:00:00Z") }), CUTOFFS),
    toCell(row({ cellKey: "d", riskScore: 0.1, reportsHandled: 5 }), CUTOFFS),
  ];

  it("counts cleaned, recurring and high-risk cells and the median delay", () => {
    expect(summarize(cells)).toEqual({
      cellsCleaned: 4,
      reportsHandled: 11,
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
