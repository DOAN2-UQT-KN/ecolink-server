import { Prisma } from "@prisma/client";
import { CAMPAIGN_OPEN_STATUSES, SOS_NEARBY_ORG_RADIUS_KM } from "@da2/constants";

type Tx = Prisma.TransactionClient;

/**
 * Active organizations within 5 km of `target` (a geography expression): their own location, or a
 * meeting point of one of their campaigns in `campaignStatuses`. Unordered. Each has an owner: the
 * database refuses an organization without one (`organizations_owner_guard`).
 */
export async function organizationIdsNear(
  tx: Tx,
  target: Prisma.Sql,
  campaignStatuses: readonly number[],
): Promise<string[]> {
  const metres = SOS_NEARBY_ORG_RADIUS_KM * 1000;
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT o.id
    FROM organizations o
    WHERE o.deleted_at IS NULL
      AND o.status = 1
      AND (
        (o.latitude IS NOT NULL AND o.longitude IS NOT NULL
          AND ST_DWithin(ST_SetSRID(ST_MakePoint(o.longitude, o.latitude), 4326)::geography, ${target}, ${metres}))
        OR EXISTS (
          SELECT 1
          FROM campaigns c
          JOIN campaign_meeting_points mp ON mp.campaign_id = c.id AND mp.deleted_at IS NULL
          WHERE c.organization_id = o.id
            AND c.deleted_at IS NULL
            AND c.status IN (${Prisma.join([...campaignStatuses])})
            AND ST_DWithin(ST_SetSRID(ST_MakePoint(mp.longitude, mp.latitude), 4326)::geography, ${target}, ${metres})
        )
      )`;
  return rows.map((r) => r.id);
}

/** Organizations an admin may ask to support an area; the 5 km start at its edge. Unknown area = none. */
export function organizationIdsNearArea(tx: Tx, areaId: number): Promise<string[]> {
  return organizationIdsNear(
    tx,
    Prisma.sql`(SELECT geom::geography FROM areas WHERE id = ${areaId}::int)`,
    CAMPAIGN_OPEN_STATUSES,
  );
}
