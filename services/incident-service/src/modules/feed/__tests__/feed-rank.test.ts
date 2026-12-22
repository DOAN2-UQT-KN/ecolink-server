import { applyFilter, decodeCursor, encodeCursor, interleaveRiskPrompts, rankFeed } from "../feed-rank";
import type { FeedCandidate } from "../feed.dto";

const now = new Date("2026-12-02T12:00:00Z");
const h = (n: number) => new Date(now.getTime() + n * 3600_000);
const c = (over: Partial<FeedCandidate> & Pick<FeedCandidate, "type" | "entityId">): FeedCandidate => ({
  key: `${over.type}:${over.entityId}`,
  distanceM: 1000,
  createdAt: h(-1),
  ...over,
});

describe("rankFeed", () => {
  const candidates: FeedCandidate[] = [
    c({ type: "report", entityId: "r-old", createdAt: h(-5) }),
    c({ type: "vote", entityId: "v60", canVote: true, windowEndsAt: h(60) }),
    c({ type: "campaign", entityId: "c-short", shortSoon: true, distanceM: 3000 }),
    c({ type: "done", entityId: "d", createdAt: h(-2) }),
    c({ type: "vote", entityId: "v20", canVote: true, windowEndsAt: h(20) }),
    c({ type: "sos", entityId: "s", distanceM: 800 }),
    c({ type: "vote", entityId: "v-mine", canVote: true, isReporter: true, windowEndsAt: h(50), distanceM: 9000 }),
    c({ type: "campaign", entityId: "c-far-short", shortSoon: true, distanceM: 7000 }),
  ];

  it("orders by tier, then distance, and interleaves tier 6 by time", () => {
    expect(rankFeed(candidates, now).map((x) => `${x.entityId}@${x.rankReason}`)).toEqual([
      "s@1:sos_3km",
      "v-mine@2:vote_reporter",
      "v20@3:vote_lt24h",
      "c-short@4:campaign_short_72h",
      "v60@5:vote",
      "c-far-short@5:campaign",
      "d@6:recent",
      "r-old@6:recent",
    ]);
  });

  it("does not put an ineligible vote in tier 3", () => {
    const [x] = rankFeed([c({ type: "vote", entityId: "v", canVote: false, windowEndsAt: h(2) })], now);
    expect(x.tier).toBe(5);
  });

  it("filters, keeping SOS and only votes the viewer may cast", () => {
    const ranked = rankFeed(
      [...candidates, c({ type: "vote", entityId: "blocked", canVote: false, windowEndsAt: h(2) })],
      now,
    );
    expect(applyFilter(ranked, "vote").map((x) => x.entityId)).toEqual(["s", "v-mine", "v20", "v60"]);
    expect(applyFilter(ranked, "done").map((x) => x.entityId)).toEqual(["s", "d"]);
  });
});

describe("interleaveRiskPrompts", () => {
  const list = rankFeed(
    Array.from({ length: 25 }, (_, i) => c({ type: "report", entityId: `r${i}`, createdAt: h(-i) })),
    now,
  );
  const prompts = ["a", "b", "c", "d"].map((id) => c({ type: "risk_prompt", entityId: id }));

  it("puts the first at index 3 and then one every 10 posts", () => {
    const out = interleaveRiskPrompts(list, prompts);
    expect(out.map((x, i) => (x.type === "risk_prompt" ? i : -1)).filter((i) => i >= 0)).toEqual([3, 14, 25]);
  });

  it("appends the first one to a short feed", () => {
    const out = interleaveRiskPrompts(list.slice(0, 2), prompts);
    expect(out.map((x) => x.entityId)).toEqual(["r0", "r1", "a"]);
  });
});

describe("cursor", () => {
  it("round-trips", () => expect(decodeCursor(encodeCursor(40))).toBe(40));
  it("starts at 0 without a cursor", () => expect(decodeCursor(undefined)).toBe(0));
  it("rejects garbage", () => expect(() => decodeCursor("nope")).toThrow());
});
