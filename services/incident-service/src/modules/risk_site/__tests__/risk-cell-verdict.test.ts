import { resolveCellVerdict, type CellAnswer } from "../risk-cell-verdict";

const NOW = new Date("2026-12-22T00:00:00Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000);
const yes = (over: Partial<CellAnswer> = {}): CellAnswer => ({ verdict: "yes", observedAt: NOW, distanceM: 50, ...over });
const no = (over: Partial<CellAnswer> = {}): CellAnswer => ({ verdict: "no", observedAt: NOW, distanceM: 50, ...over });

describe("resolveCellVerdict", () => {
  it("no answers -> unconfirmed", () => {
    expect(resolveCellVerdict([], NOW)).toBe("unconfirmed");
  });

  it("one 'none' alone never makes the cell clean, even nearby and fresh", () => {
    expect(resolveCellVerdict([no()], NOW)).toBe("unconfirmed");
  });

  it("two nearby, fresh 'none' -> no_trash", () => {
    expect(resolveCellVerdict([no(), no()], NOW)).toBe("no_trash");
  });

  it("far, unknown-position or old 'none' weigh half", () => {
    expect(resolveCellVerdict([no({ distanceM: 800 }), no({ distanceM: null })], NOW)).toBe("unconfirmed");
    expect(resolveCellVerdict([no(), no({ observedAt: daysAgo(45) })], NOW)).toBe("unconfirmed");
    expect(resolveCellVerdict([no(), no({ distanceM: 800 }), no({ distanceM: null })], NOW)).toBe("no_trash");
  });

  it("one 'trash' is enough -> has_trash", () => {
    expect(resolveCellVerdict([yes()], NOW)).toBe("has_trash");
    expect(resolveCellVerdict([yes(), no()], NOW)).toBe("has_trash");
  });

  it("'trash' against enough 'none' -> disputed", () => {
    expect(resolveCellVerdict([yes(), no(), no()], NOW)).toBe("disputed");
  });
});
