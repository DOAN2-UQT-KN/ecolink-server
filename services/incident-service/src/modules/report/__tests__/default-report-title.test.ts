import { defaultReportTitle } from "../default-report-title";

describe("defaultReportTitle", () => {
  it("names the place type and the first part of the address", () => {
    expect(defaultReportTitle("ALLEY", "12 Lê Lợi, Bến Nghé, Quận 1")).toEqual({
      vi: "Rác tại hẻm, 12 Lê Lợi",
      en: "Trash at alley, 12 Lê Lợi",
    });
  });

  it("works without an address", () => {
    expect(defaultReportTitle("OTHER", null)).toEqual({ vi: "Rác tại điểm rác", en: "Trash at trash spot" });
  });

  it("never exceeds the column length", () => {
    const t = defaultReportTitle("STREET", "x".repeat(500));
    expect(t.vi.length).toBeLessThanOrEqual(200);
    expect(t.en.length).toBeLessThanOrEqual(200);
  });
});
