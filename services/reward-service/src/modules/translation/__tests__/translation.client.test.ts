import { translateText } from "../translation.client";

const fetchMock = jest.fn();

describe("translateText", () => {
  beforeEach(() => {
    global.fetch = fetchMock as never;
    process.env.INTERNAL_AI_API_KEY = "test-key";
  });

  it("returns both languages on success", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ detected_language: "vi", vn: "Rác thải", en: "Waste" }),
    });
    await expect(translateText(" Rác thải ")).resolves.toEqual({ vi: "Rác thải", en: "Waste" });
  });

  it("keeps text that is already English", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ detected_language: "en", vn: "Rác thải", en: "Waste" }),
    });
    await expect(translateText("Waste")).resolves.toEqual({ vi: "Rác thải", en: "Waste" });
  });

  it("returns empty text without calling ai-service", async () => {
    await expect(translateText("  ")).resolves.toEqual({ vi: "", en: "" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("throws with the reason on a non-2xx answer", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 500,
      text: async () => "Error code: 402 - out of credit",
    });
    await expect(translateText("Rác thải")).rejects.toThrow(/HTTP 500 .*402 - out of credit/);
  });

  it("throws on a network error", async () => {
    fetchMock.mockRejectedValue(new Error("fetch failed"));
    await expect(translateText("Rác thải")).rejects.toThrow("fetch failed");
  });

  it("throws on a blank translation", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ detected_language: "vi", vn: "Rác thải", en: "" }),
    });
    await expect(translateText("Rác thải")).rejects.toThrow("blank translation");
  });

  it("throws when INTERNAL_AI_API_KEY is missing", async () => {
    delete process.env.INTERNAL_AI_API_KEY;
    await expect(translateText("Rác thải")).rejects.toThrow("INTERNAL_AI_API_KEY is not set");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
