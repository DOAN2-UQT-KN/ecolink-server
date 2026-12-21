import {
  SuggestedAction,
  buildAreaSuggestions,
  scoreArea,
  suggestAction,
  type ReportAreaRow,
} from "../area-suggestion";

const NOW = new Date("2026-12-22T00:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (n: number) => new Date(NOW.getTime() - n * DAY);
const ORIGIN = { latitude: 10.77, longitude: 106.7 };
const T = { high: 0.8, medium: 0.4 };

function reportRow(cellKey: string, over: Partial<ReportAreaRow> = {}): ReportAreaRow {
  return {
    cellKey,
    reportCount: 1,
    maxSeverity: 3,
    waitingSince: daysAgo(10),
    reportIds: [`r-${cellKey}`],
    centerLat: ORIGIN.latitude,
    centerLng: ORIGIN.longitude,
    ...over,
  };
}

describe("suggestAction", () => {
  const base = { now: NOW, lastCleanedAt: null };
  it.each([
    [2, "high", SuggestedAction.PRIORITIZE_CAMPAIGN],
    [2, "medium", SuggestedAction.HANDLE_EXISTING],
    [1, "low", SuggestedAction.HANDLE_EXISTING],
    [1, null, SuggestedAction.HANDLE_EXISTING],
    [0, "high", SuggestedAction.INVITE_VERIFICATION],
    [0, "medium", SuggestedAction.KEEP_MONITORING],
    [0, null, SuggestedAction.KEEP_MONITORING],
  ] as const)("%i free reports, risk %s → %s", (count, riskLevel, expected) => {
    expect(suggestAction({ ...base, freeReportCount: count, riskLevel })).toBe(expected);
  });

  it("recently cleaned + high risk + nothing reported → monitor re-contamination", () => {
    expect(
      suggestAction({ now: NOW, freeReportCount: 0, riskLevel: "high", lastCleanedAt: daysAgo(5) }),
    ).toBe(SuggestedAction.MONITOR_RECONTAMINATION);
  });

  it("an old cleanup no longer counts as recent", () => {
    expect(
      suggestAction({ now: NOW, freeReportCount: 0, riskLevel: "high", lastCleanedAt: daysAgo(90) }),
    ).toBe(SuggestedAction.INVITE_VERIFICATION);
  });

  it("trash reported again after a cleanup is handled as an existing dumpsite", () => {
    expect(
      suggestAction({ now: NOW, freeReportCount: 3, riskLevel: "high", lastCleanedAt: daysAgo(5) }),
    ).toBe(SuggestedAction.PRIORITIZE_CAMPAIGN);
  });
});

describe("scoreArea", () => {
  const base = { freeReportCount: 1, waitingDays: 10, distanceKm: 1, radiusKm: 5 };

  it("risk only adds: low or missing forecast never lowers the score", () => {
    const none = scoreArea({ ...base, maxSeverity: 4, riskLevel: null });
    expect(scoreArea({ ...base, maxSeverity: 4, riskLevel: "low" })).toBe(none);
    expect(scoreArea({ ...base, maxSeverity: 4, riskLevel: "high" })).toBeGreaterThan(none);
  });

  it("a more serious low-risk dumpsite at the edge beats a milder high-risk one next door", () => {
    const serious = scoreArea({ ...base, maxSeverity: 5, distanceKm: 5, riskLevel: "low" });
    const milder = scoreArea({ ...base, maxSeverity: 4, distanceKm: 0, riskLevel: "high" });
    expect(serious).toBeGreaterThan(milder);
  });

  it("longer wait and more reports rank higher", () => {
    const s = (o: Partial<typeof base>) => scoreArea({ ...base, ...o, maxSeverity: 3, riskLevel: null });
    expect(s({ waitingDays: 40 })).toBeGreaterThan(s({ waitingDays: 1 }));
    expect(s({ freeReportCount: 5 })).toBeGreaterThan(s({ freeReportCount: 1 }));
  });
});

describe("buildAreaSuggestions", () => {
  const build = (over: Partial<Parameters<typeof buildAreaSuggestions>[0]>) =>
    buildAreaSuggestions({
      reports: [],
      risks: [],
      history: [],
      thresholds: T,
      origin: ORIGIN,
      radiusKm: 5,
      now: NOW,
      limit: 20,
      ...over,
    });

  it("areas with free reports come before empty high-risk ones", () => {
    const areas = build({
      reports: [reportRow("250:1:1", { maxSeverity: 1 })],
      risks: [
        { cellKey: "250:1:1", risk: 0.1, centerLat: ORIGIN.latitude, centerLng: ORIGIN.longitude },
        { cellKey: "250:2:2", risk: 0.95, centerLat: ORIGIN.latitude, centerLng: ORIGIN.longitude },
      ],
    });
    expect(areas.map((a) => a.cellKey)).toEqual(["250:1:1", "250:2:2"]);
    expect(areas[0]).toMatchObject({ riskLevel: "low", suggestedAction: SuggestedAction.HANDLE_EXISTING });
    expect(areas[1]).toMatchObject({
      riskLevel: "high",
      freeReportCount: 0,
      suggestedAction: SuggestedAction.INVITE_VERIFICATION,
    });
  });

  it("a severe low-risk dumpsite ranks above a milder high-risk one", () => {
    const areas = build({
      reports: [reportRow("250:1:1", { maxSeverity: 5 }), reportRow("250:2:2", { maxSeverity: 3 })],
      risks: [
        { cellKey: "250:1:1", risk: 0.1, centerLat: 0, centerLng: 0 },
        { cellKey: "250:2:2", risk: 0.9, centerLat: 0, centerLng: 0 },
      ],
    });
    expect(areas.map((a) => a.cellKey)).toEqual(["250:1:1", "250:2:2"]);
  });

  it("skips medium/low-risk cells with nothing reported and no history", () => {
    const areas = build({
      risks: [{ cellKey: "250:3:3", risk: 0.5, centerLat: 0, centerLng: 0 }],
    });
    expect(areas).toEqual([]);
  });

  it("keeps cells with history even without a forecast, and works without an active run", () => {
    const areas = build({
      thresholds: null,
      history: [
        {
          cellKey: "250:4:4",
          lastCleanedAt: daysAgo(3),
          submittedCount: 2,
          cleanupCount: 1,
          centerLat: ORIGIN.latitude,
          centerLng: ORIGIN.longitude,
        },
      ],
    });
    expect(areas).toHaveLength(1);
    expect(areas[0]).toMatchObject({ riskLevel: null, suggestedAction: SuggestedAction.KEEP_MONITORING });
  });

  it("respects the limit", () => {
    const reports = Array.from({ length: 5 }, (_, i) => reportRow(`250:${i}:0`));
    expect(build({ reports, limit: 2 })).toHaveLength(2);
  });
});
