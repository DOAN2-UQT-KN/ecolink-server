import { createHash } from "crypto";
import type { RiskTier } from "../risk_cell/risk-tier";

/** Prompts shown at once near a user. */
export const PROMPT_LIMIT = 5;
/**
 * Share of medium/low cells asked about as well, so the answers also measure what the model misses.
 * Without them every answer is about a high cell and the evaluation is biased.
 */
export const SAMPLE_SHARE = 0.15;

export interface PromptCandidate {
  cellKey: string;
  tier: RiskTier;
  distanceM: number;
  /** An organization asked people nearby to check this cell and nobody settled it yet. */
  requested: boolean;
}

/**
 * Whether a medium/low cell is in this user's sample. A hash, not a random draw: the same user sees
 * the same cells on every refresh (no re-rolling until a cell shows up), and different users get
 * different cells, so the sample covers the area.
 */
export function inSample(userId: string, version: string, cellKey: string, share = SAMPLE_SHARE): boolean {
  const h = createHash("sha256").update(`${userId}|${version}|${cellKey}`).digest();
  return h.readUInt32BE(0) / 0x1_0000_0000 < share;
}

/**
 * Cells to ask a user about, from the unanswered cells around them: requested cells first, then high
 * cells, nearest first; one slot is kept for a sampled medium/low cell when there is one, and sampled
 * cells fill what high cells leave. The feed card looks the same for every tier.
 */
export function pickPrompts(
  candidates: readonly PromptCandidate[],
  userId: string,
  version: string,
  limit = PROMPT_LIMIT,
): PromptCandidate[] {
  const byDistance = (a: PromptCandidate, b: PromptCandidate) => a.distanceM - b.distanceM;
  const requested = candidates.filter((c) => c.requested).sort(byDistance);
  const high = candidates.filter((c) => !c.requested && c.tier === "high").sort(byDistance);
  const sampled = candidates
    .filter((c) => !c.requested && c.tier !== "high" && inSample(userId, version, c.cellKey))
    .sort(byDistance);

  const reserved = Math.min(sampled.length, Math.max(1, Math.round(limit * SAMPLE_SHARE)));
  const primary = [...requested, ...high].slice(0, limit - reserved);
  const picked = [...primary, ...sampled.slice(0, limit - primary.length)];
  return picked.sort((a, b) => Number(b.requested) - Number(a.requested) || byDistance(a, b));
}

/** Cells of the levels a user filtered on: requested cells first, then nearest first, without sampling. */
export function pickOfTiers(
  candidates: readonly PromptCandidate[],
  tiers: readonly RiskTier[],
  limit = PROMPT_LIMIT,
): PromptCandidate[] {
  return candidates
    .filter((c) => tiers.includes(c.tier))
    .sort((a, b) => Number(b.requested) - Number(a.requested) || a.distanceM - b.distanceM)
    .slice(0, limit);
}
