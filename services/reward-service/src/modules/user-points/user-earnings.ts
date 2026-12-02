import prisma from "../../config/prisma.client";
import { EARNING_TRANSACTION_TYPES } from "../green-point/green-point-transaction.constants";

export const USER_EARNINGS_LIMIT = 50;

export interface UserEarningInput {
  userId: string;
  types: string[];
  since: Date;
  resourceIds?: string[];
}

export interface UserEarning {
  type: string;
  resourceId: string;
  points: number;
  createdAt: Date;
  expiresAt: Date | null;
  /** Vote milestone rows: the milestone reached. */
  threshold: number | null;
}

/** Only earning types may be asked for; anything else is dropped. */
export function earningTypesOf(types: string[]): string[] {
  return [...new Set(types)].filter((t) => EARNING_TRANSACTION_TYPES.includes(t));
}

function thresholdOf(metadata: unknown): number | null {
  if (!metadata || typeof metadata !== "object") return null;
  const v = (metadata as Record<string, unknown>).threshold;
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/**
 * A user's earning rows since a date, newest first, with the expiry of the lot each created
 * (incident-service's feed, specs/019 R7).
 */
export async function listUserEarnings(input: UserEarningInput): Promise<UserEarning[]> {
  const types = earningTypesOf(input.types);
  if (types.length === 0) return [];
  const rows = await prisma.greenPointTransaction.findMany({
    where: {
      userId: input.userId,
      type: { in: types },
      createdAt: { gte: input.since },
      ...(input.resourceIds?.length ? { resourceId: { in: input.resourceIds } } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: USER_EARNINGS_LIMIT,
    select: {
      type: true,
      resourceId: true,
      points: true,
      createdAt: true,
      metadata: true,
      lot: { select: { expiresAt: true } },
    },
  });
  return rows.map((r) => ({
    type: r.type,
    resourceId: r.resourceId,
    points: r.points,
    createdAt: r.createdAt,
    expiresAt: r.lot?.expiresAt ?? null,
    threshold: thresholdOf(r.metadata),
  }));
}
