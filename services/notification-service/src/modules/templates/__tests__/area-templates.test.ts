import { notificationTemplateEngine as engine } from "../notification-template.engine";

// templatesRoot() is relative to the working directory: jest runs at the service root.
const NOTE = `<b>"Sat" & 'Sun'</b> <script>x</script>`;

describe("area notification templates", () => {
  describe.each(["vi", "en"] as const)("%s", (locale) => {
    const render = (kind: "AREA_SUPPORT_REQUEST" | "AREA_VERIFY_INVITE", data: Record<string, string>) => {
      const out = engine.renderWebsiteTemplates(kind, data, locale);
      for (const text of [out.title, out.body]) {
        expect(text.trim()).not.toBe("");
        expect(text).not.toMatch(/\{\{|\}\}|undefined/);
      }
      return out;
    };

    it.each([
      ["", ""],
      ["", NOTE],
      ["2", ""],
      ["2", NOTE],
    ])("support request with report count %j and note %j", (approvedReportCount, note) => {
      const { body } = render("AREA_SUPPORT_REQUEST", {
        areaName: "Phường Thủ Đức",
        organizationName: "Green Org",
        approvedReportCount,
        note,
      });
      expect(body).toContain("Phường Thủ Đức");
      expect(body).toContain("Green Org");
      const none = locale === "vi" ? "Hiện chưa có báo cáo" : "No approved reports";
      expect(body.includes(none)).toBe(!approvedReportCount);
      expect(body.includes(": 2.")).toBe(approvedReportCount === "2");
      // Verbatim: the website shows the body as text, so entities would be visible.
      const label = locale === "vi" ? "Ghi chú của quản trị viên: " : "Note from the admin: ";
      expect(body.includes(label)).toBe(!!note);
      if (note) expect(body.trimEnd().endsWith(label + note)).toBe(true);
    });

    it("verification invitation", () => {
      expect(render("AREA_VERIFY_INVITE", { areaName: "Phường Thủ Đức" }).body).toContain("Phường Thủ Đức");
    });
  });
});
