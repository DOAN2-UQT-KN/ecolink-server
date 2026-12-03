import type { ReportCategory } from "@prisma/client";

// shortcut: template title, replace with an AI title once ai-service has an endpoint (specs/019 R10).

const PLACE: Record<ReportCategory, { vi: string; en: string }> = {
  WATERWAY: { vi: "kênh rạch", en: "waterway" },
  BEACH: { vi: "bãi biển", en: "beach" },
  MARKET: { vi: "chợ", en: "market" },
  SCHOOL: { vi: "trường học", en: "school" },
  PARK: { vi: "công viên", en: "park" },
  INDUSTRIAL_ZONE: { vi: "khu công nghiệp", en: "industrial zone" },
  ALLEY: { vi: "hẻm", en: "alley" },
  STREET: { vi: "đường phố", en: "street" },
  ILLEGAL_DUMP: { vi: "bãi rác tự phát", en: "illegal dump" },
  DRAIN: { vi: "cống thoát nước", en: "drain" },
  OPEN_BURNING: { vi: "điểm đốt rác", en: "open burning spot" },
  OTHER: { vi: "điểm rác", en: "trash spot" },
};

const MAX = 200;

/** First part of an address ("12 Lê Lợi, Bến Nghé, Q1" → "12 Lê Lợi"), at most 80 chars. */
function shortAddress(address: string | null | undefined): string {
  return (address ?? "").split(",")[0].trim().slice(0, 80);
}

/** Title for a report sent without one, in both languages. */
export function defaultReportTitle(
  category: ReportCategory,
  detailAddress: string | null | undefined,
): { vi: string; en: string } {
  const place = PLACE[category] ?? PLACE.OTHER;
  const where = shortAddress(detailAddress);
  const vi = where ? `Rác tại ${place.vi}, ${where}` : `Rác tại ${place.vi}`;
  const en = where ? `Trash at ${place.en}, ${where}` : `Trash at ${place.en}`;
  return { vi: vi.slice(0, MAX), en: en.slice(0, MAX) };
}
