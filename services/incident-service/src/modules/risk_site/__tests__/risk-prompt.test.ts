import { inSample, pickPrompts, PROMPT_LIMIT, type PromptCandidate } from "../risk-prompt";

const USER = "11111111-1111-1111-1111-111111111111";
const V = "hcm-test";
const cell = (cellKey: string, tier: PromptCandidate["tier"], distanceM: number, requested = false): PromptCandidate => ({
  cellKey,
  tier,
  distanceM,
  requested,
});

/** `n` medium cells that are / are not in USER's sample. */
function mediums(n: number, sampled: boolean): PromptCandidate[] {
  const out: PromptCandidate[] = [];
  for (let i = 0; out.length < n; i++) {
    const key = `250:${i}:0`;
    if (inSample(USER, V, key) === sampled) out.push(cell(key, "medium", 900 - out.length));
  }
  return out;
}

describe("inSample", () => {
  it("is stable for the same user and cell", () => {
    expect(inSample(USER, V, "250:1:2")).toBe(inSample(USER, V, "250:1:2"));
  });

  it("takes about SAMPLE_SHARE of cells", () => {
    let hits = 0;
    for (let i = 0; i < 4000; i++) if (inSample(USER, V, `250:${i}:7`)) hits++;
    expect(hits / 4000).toBeGreaterThan(0.12);
    expect(hits / 4000).toBeLessThan(0.18);
  });
});

describe("pickPrompts", () => {
  const highs = Array.from({ length: 8 }, (_, i) => cell(`250:h${i}:0`, "high", 100 + i * 10));

  it("keeps one slot for a sampled medium/low cell when high cells could fill all", () => {
    const [s] = mediums(1, true);
    const picked = pickPrompts([...highs, s, ...mediums(3, false)], USER, V);
    expect(picked).toHaveLength(PROMPT_LIMIT);
    expect(picked.filter((c) => c.tier === "high")).toHaveLength(PROMPT_LIMIT - 1);
    expect(picked).toContainEqual(s);
  });

  it("never picks medium/low cells outside the sample", () => {
    const picked = pickPrompts([...highs.slice(0, 2), ...mediums(5, false)], USER, V);
    expect(picked.map((c) => c.tier)).toEqual(["high", "high"]);
  });

  it("sampled cells fill what high cells leave", () => {
    const picked = pickPrompts([highs[0], ...mediums(4, true)], USER, V);
    expect(picked).toHaveLength(PROMPT_LIMIT);
  });

  it("requested cells come first, whatever their tier, then nearest first", () => {
    const req = cell("250:r:0", "low", 950, true);
    const picked = pickPrompts([...highs, req], USER, V);
    expect(picked[0]).toBe(req);
    const rest = picked.slice(1).map((c) => c.distanceM);
    expect(rest).toEqual([...rest].sort((a, b) => a - b));
  });
});
