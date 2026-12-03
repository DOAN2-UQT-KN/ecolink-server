/** Bảng tin (specs/019). Shapes in contracts/api.md; responses are snake_cased by middleware. */

export const FEED_TYPES = ["sos", "vote", "campaign", "report", "done", "risk_prompt", "milestone"] as const;
export type FeedType = (typeof FEED_TYPES)[number];

export const FEED_FILTERS = ["all", "vote", "campaign", "report", "done"] as const;
export type FeedFilter = (typeof FEED_FILTERS)[number];

export type FeedOrigin = "gps" | "home";

export const FEED_RADIUS_M = { sos: 3000, near: 5000, risk: 1000 } as const;
export const FEED_RECENT_DAYS = 14;
export const FEED_DEFAULT_LIMIT = 20;
export const FEED_MAX_LIMIT = 30;

/** One post before ranking: what the tiers need, nothing else. */
export interface FeedCandidate {
  /** `"{type}:{entityId}"`; unique in a feed. */
  key: string;
  type: FeedType;
  entityId: string;
  distanceM: number | null;
  createdAt: Date;
  /** vote */
  canVote?: boolean;
  isReporter?: boolean;
  windowEndsAt?: Date;
  /** campaign: a shift short of its minimum starting within 72 h. */
  shortSoon?: boolean;
}

export interface RankedCandidate extends FeedCandidate {
  tier: number;
  rankReason: string;
}

export interface FeedActor {
  kind: "user" | "organization";
  id: string;
  name: string;
  avatar: string | null;
  verified: boolean;
}

export interface FeedItem {
  id: string;
  type: FeedType;
  entityId: string;
  createdAt: Date;
  rankReason: string;
  distanceM: number | null;
  actor: FeedActor | null;
  location: { address: string | null; latitude: number | null; longitude: number | null } | null;
  payload: Record<string, unknown>;
}

export interface FeedPage {
  items: FeedItem[];
  nextCursor: string | null;
  meta: { needsLocation: boolean; generatedAt: Date };
}

export interface FeedQuery {
  userId: string;
  role?: string | null;
  lat?: number;
  lng?: number;
  origin: FeedOrigin;
  filter: FeedFilter;
  cursor?: string;
  limit: number;
}
