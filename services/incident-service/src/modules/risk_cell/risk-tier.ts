import type { Prisma } from "@prisma/client";
import prisma from "../../config/prisma.client";

/**
 * The one way the app names a dumpsite-risk score. `risk` is a relative score, skewed per run, so a
 * tier is a rank inside its run (high = top 10 %, medium = top 50 %), never a fixed cut or a percentage.
 * Only admins see the raw score.
 */
export type RiskTier = "high" | "medium" | "low";

export interface RiskThresholds {
  version: string;
  /** risk at the 90th percentile of the run: at or above is "high". */
  high: number;
  /** risk at the median of the run: at or above is "medium". */
  medium: number;
}

export function riskTier(risk: number, t: Pick<RiskThresholds, "high" | "medium">): RiskTier {
  if (risk >= t.high) return "high";
  if (risk >= t.medium) return "medium";
  return "low";
}

// Runs are never changed after import, so a run's thresholds can be cached for the process lifetime.
const cache = new Map<string, RiskThresholds>();

/** Thresholds of the active run, or null when no run is active. */
export async function activeRiskThresholds(
  db: Prisma.TransactionClient = prisma,
): Promise<RiskThresholds | null> {
  const run = await db.riskModelRun.findFirst({ where: { isActive: true }, select: { version: true } });
  return run ? runRiskThresholds(run.version, db) : null;
}

/** Thresholds of any imported run that has cells. */
export async function runRiskThresholds(
  version: string,
  db: Prisma.TransactionClient = prisma,
): Promise<RiskThresholds> {
  const hit = cache.get(version);
  if (hit) return hit;
  const [row] = await db.$queryRaw<{ high: number; medium: number }[]>`
    SELECT percentile_disc(0.9) WITHIN GROUP (ORDER BY risk) AS high,
           percentile_disc(0.5) WITHIN GROUP (ORDER BY risk) AS medium
    FROM risk_cells WHERE version = ${version}`;
  const t = { version, high: row.high, medium: row.medium };
  cache.set(version, t);
  return t;
}
