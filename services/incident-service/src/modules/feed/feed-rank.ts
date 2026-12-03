import { HttpError, HTTP_STATUS } from "../../constants/http-status";
import { FEED_RADIUS_M, type FeedCandidate, type FeedFilter, type RankedCandidate } from "./feed.dto";

const HOUR_MS = 60 * 60 * 1000;

/** Tier and reason of a post (spec FR-013). risk_prompt has none: it is interleaved. */
export function tierOf(c: FeedCandidate, now: Date): { tier: number; rankReason: string } {
  switch (c.type) {
    case "sos":
      return { tier: 1, rankReason: "1:sos_3km" };
    case "vote":
      if (c.isReporter) return { tier: 2, rankReason: "2:vote_reporter" };
      if (c.canVote && c.windowEndsAt && c.windowEndsAt.getTime() - now.getTime() < 24 * HOUR_MS) {
        return { tier: 3, rankReason: "3:vote_lt24h" };
      }
      return { tier: 5, rankReason: "5:vote" };
    case "campaign":
      if (c.shortSoon && c.distanceM != null && c.distanceM <= FEED_RADIUS_M.near) {
        return { tier: 4, rankReason: "4:campaign_short_72h" };
      }
      return { tier: 5, rankReason: "5:campaign" };
    case "risk_prompt":
      return { tier: 0, rankReason: "risk:1km" };
    default:
      return { tier: 6, rankReason: "6:recent" };
  }
}

const byDistanceThenTime = (a: RankedCandidate, b: RankedCandidate) =>
  (a.distanceM ?? Number.POSITIVE_INFINITY) - (b.distanceM ?? Number.POSITIVE_INFINITY) ||
  b.createdAt.getTime() - a.createdAt.getTime() ||
  a.key.localeCompare(b.key);

const byTime = (a: RankedCandidate, b: RankedCandidate) =>
  b.createdAt.getTime() - a.createdAt.getTime() || a.key.localeCompare(b.key);

/**
 * Tiers 1–5: nearest first, then newest; tier 6 (reports, summaries, milestones) interleaved by
 * time. Without a location every distance is null, so each tier is newest first.
 */
export function rankFeed(candidates: FeedCandidate[], now: Date): RankedCandidate[] {
  return candidates
    .filter((c) => c.type !== "risk_prompt")
    .map((c) => ({ ...c, ...tierOf(c, now) }))
    .sort((a, b) => a.tier - b.tier || (a.tier === 6 ? byTime(a, b) : byDistanceThenTime(a, b)));
}

/** SOS stays whatever the filter; "vote" keeps only posts the viewer may vote on. */
export function applyFilter(list: RankedCandidate[], filter: FeedFilter): RankedCandidate[] {
  if (filter === "all") return list;
  return list.filter((c) => {
    if (c.type === "sos") return true;
    if (filter === "vote") return c.type === "vote" && c.canVote === true;
    return c.type === filter;
  });
}

/** Risk questions at index 3, then every 10 posts (at most one per 10). */
export function interleaveRiskPrompts(list: RankedCandidate[], prompts: FeedCandidate[]): RankedCandidate[] {
  const out = [...list];
  let at = 3;
  for (const p of prompts) {
    if (at > out.length) {
      // A short feed still gets its first question, at the end.
      if (at === 3) out.push({ ...p, ...tierOf(p, new Date(0)) });
      break;
    }
    out.splice(at, 0, { ...p, ...tierOf(p, new Date(0)) });
    at += 11;
  }
  return out;
}

/** Opaque cursor: an offset into the list ranked again on every request (research R2). */
export function encodeCursor(offset: number): string {
  return Buffer.from(JSON.stringify({ v: 1, o: offset })).toString("base64url");
}

export function decodeCursor(cursor: string | undefined): number {
  if (!cursor) return 0;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as { v?: unknown; o?: unknown };
    if (parsed.v === 1 && Number.isInteger(parsed.o) && (parsed.o as number) >= 0) return parsed.o as number;
  } catch {
    // fall through
  }
  throw new HttpError(HTTP_STATUS.BAD_REQUEST.withMessage("Invalid cursor"));
}
