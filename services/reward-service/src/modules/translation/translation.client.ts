type TranslationResult = {
  detected_language: "vi" | "en";
  vn: string;
  en: string;
};

/**
 * Calls the ai-service service-to-service translation route. Uses the shared
 * `INTERNAL_AI_API_KEY` so background workers can translate without needing a
 * per-user JWT.
 *
 * Throws on any failure (missing config, non-2xx, network, blank result) so the
 * queue worker retries the job and marks it failed instead of saving the source
 * text as a translation.
 */
export async function translateText(
  text: string,
): Promise<{ vi: string; en: string }> {
  const trimmed = text.trim();
  if (!trimmed) return { vi: "", en: "" };

  const base = (process.env.AI_SERVICE_URL || "http://localhost:3004").replace(
    /\/$/,
    "",
  );
  const apiKey = (process.env.INTERNAL_AI_API_KEY ?? "").trim();
  if (!apiKey) {
    throw new Error("translateText: INTERNAL_AI_API_KEY is not set");
  }

  const res = await fetch(`${base}/internal/v1/translate`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-internal-api-key": apiKey,
    },
    body: JSON.stringify({ content: trimmed }),
  });
  if (!res.ok) {
    // Read body for diagnostics (FastAPI returns {"detail": "..."} on errors).
    const bodyText = await res.text().catch(() => "");
    throw new Error(
      `translateText HTTP ${res.status} from ai-service: ${bodyText.slice(0, 500)}`,
    );
  }
  const data = (await res.json()) as TranslationResult;
  if (!data.vn?.trim() || !data.en?.trim()) {
    throw new Error("translateText: ai-service returned a blank translation");
  }
  return { vi: data.vn, en: data.en };
}
