import { Prisma } from "@prisma/client";
import { CampaignStatus, OWNER_ROLES, SOS_NEARBY_ORG_RADIUS_KM } from "@da2/constants";

type Tx = Prisma.TransactionClient;

/** The organization `o` can be notified: active, not deleted, with an owner. */
export const canBeNotified = Prisma.sql`
  o.deleted_at IS NULL AND o.status = 1
  AND EXISTS (SELECT 1 FROM organization_members m
              WHERE m.organization_id = o.id AND m.deleted_at IS NULL
                AND m.role IN (${Prisma.join([...OWNER_ROLES])}))`;

/**
 * The organizations an SOS at `point` asks for help: those registered in its area or, only when there
 * is none, those within 5 km by an operating area, their own location or a meeting point of an
 * upcoming / active campaign. Unordered.
 */
export async function organizationIdsToAsk(
  tx: Tx,
  point: { latitude: number; longitude: number },
  excludedOrganizationId: string,
): Promise<string[]> {
  // Inside both queries: an organization that cannot be asked must not suppress the 5 km rule.
  const canBeAsked = Prisma.sql`${canBeNotified} AND o.id <> ${excludedOrganizationId}::uuid`;

  const registered = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT o.id
    FROM organization_areas oa
    JOIN organizations o ON o.id = oa.organization_id
    WHERE oa.area_id = (SELECT area_id_at(${point.latitude}, ${point.longitude})) AND ${canBeAsked}`;
  if (registered.length > 0) return registered.map((r) => r.id);

  const from = Prisma.sql`ST_SetSRID(ST_MakePoint(${point.longitude}, ${point.latitude}), 4326)::geography`;
  const metres = SOS_NEARBY_ORG_RADIUS_KM * 1000;
  // MATERIALIZED: the areas are measured once, not per organization.
  const near = await tx.$queryRaw<Array<{ id: string }>>`
    WITH near_areas AS MATERIALIZED (
      SELECT id FROM areas WHERE ST_DWithin(geom::geography, ${from}, ${metres})
    )
    SELECT o.id
    FROM organizations o
    WHERE ${canBeAsked}
      AND (
        EXISTS (SELECT 1 FROM organization_areas oa JOIN near_areas a ON a.id = oa.area_id
                WHERE oa.organization_id = o.id)
        OR (o.latitude IS NOT NULL AND o.longitude IS NOT NULL
          AND ST_DWithin(ST_SetSRID(ST_MakePoint(o.longitude, o.latitude), 4326)::geography, ${from}, ${metres}))
        OR EXISTS (
          SELECT 1
          FROM campaigns c
          JOIN campaign_meeting_points mp ON mp.campaign_id = c.id AND mp.deleted_at IS NULL
          WHERE c.organization_id = o.id
            AND c.deleted_at IS NULL
            AND c.status IN (${CampaignStatus.UPCOMING}, ${CampaignStatus.ACTIVE})
            AND ST_DWithin(ST_SetSRID(ST_MakePoint(mp.longitude, mp.latitude), 4326)::geography, ${from}, ${metres})
        )
      )`;
  return near.map((r) => r.id);
}
