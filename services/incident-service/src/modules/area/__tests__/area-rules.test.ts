import { areaRisk, areaSuggestion, type AreaRisk } from "../area-rules";

describe("areaRisk", () => {
  it.each<[string, number, number, number, AreaRisk]>([
    ["exactly 20% high", 2, 0, 10, "high"],
    ["just below 20% high", 19, 0, 100, "low"],
    ["exactly 50% high or medium", 10, 40, 100, "medium"],
    ["just below 50% high or medium", 10, 39, 100, "low"],
    ["no cells", 0, 0, 0, "none"],
  ])("%s", (_name, high, medium, total, expected) => {
    expect(areaRisk({ high, medium, total })).toBe(expected);
  });
});

describe("areaSuggestion", () => {
  it.each([
    // The four examples of the spec.
    ["high", 18, 0, "INVITE_ORGANIZATIONS"],
    ["high", 2, 0, "REQUEST_VERIFICATION"],
    ["high", 15, 3, "TRACK_PROGRESS"],
    ["low", 12, 0, "CLEAR_BACKLOG"],
    ["low", 1, 0, "NO_ACTION"],
    ["high", 9, 0, "REQUEST_VERIFICATION"],
    ["high", 10, 0, "INVITE_ORGANIZATIONS"],
    ["medium", 9, 0, "NO_ACTION"],
    ["medium", 10, 0, "CLEAR_BACKLOG"],
    ["none", 10, 0, "CLEAR_BACKLOG"],
    ["high", 200, 1, "TRACK_PROGRESS"],
  ] as const)("%s risk, %i unhandled, %i upcoming: %s", (risk, unhandled, upcoming, expected) => {
    expect(areaSuggestion({ risk, unhandled, upcoming })).toBe(expected);
  });
});
