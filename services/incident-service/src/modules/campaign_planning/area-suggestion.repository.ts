import { Prisma } from "@prisma/client";
import prisma from "../../config/prisma.client";
import { ReportStatus } from "../../constants/status.enum";
import { GRID_SIZE_M } from "../grid_cell/grid-cell.service";
import type { GridHistoryRow, ReportAreaRow, RiskCellRow } from "./area-suggestion";

export interface AreaQuery {
  latitude: number;
  longitude: number;
  radiusM: number;
  /** Cell size of the active run (250 m). */
  gridSizeM: number;
  /** Campaign being edited: the reports it already holds count as free. */
  campaignId: string | null;
}

const origin = (q: AreaQuery) =>
  Prisma.sql`ST_SetSRID(ST_MakePoint(${q.longitude}, ${q.latitude}), 4326)::geography`;

/** Centre (WGS84) of a cell from its key "size:x:y", the inverse of grid_cell_key(). */
const keyCenter = (key: Prisma.Sql) => Prisma.sql`ST_Transform(ST_SetSRID(ST_MakePoint(
  (split_part(${key}, ':', 2)::bigint + 0.5) * split_part(${key}, ':', 1)::int,
  (split_part(${key}, ':', 3)::bigint + 0.5) * split_part(${key}, ':', 1)::int), 32648), 4326)`;

export const areaSuggestionRepository = {
  /** Free reports in the radius grouped by area; same "free" rule as assertReportsSelectable. */
  async freeReportsByArea(q: AreaQuery): Promise<ReportAreaRow[]> {
    return prisma.$queryRaw<ReportAreaRow[]>`
      SELECT grid_cell_key(r."latitude", r."longitude", ${q.gridSizeM}::int) AS "cellKey",
             count(*)::int AS "reportCount",
             max(r."severity_level")::int AS "maxSeverity",
             min(COALESCE(r."moderated_at", r."created_at")) AS "waitingSince",
             array_agg(r."id"::text ORDER BY r."severity_level" DESC NULLS LAST, r."created_at") AS "reportIds",
             avg(r."latitude")::float8 AS "centerLat",
             avg(r."longitude")::float8 AS "centerLng"
      FROM "reports" r
      WHERE r."deleted_at" IS NULL
        AND r."latitude" IS NOT NULL AND r."longitude" IS NOT NULL
        AND ST_DWithin(r."location", ${origin(q)}, ${q.radiusM})
        AND ((r."campaign_id" IS NULL AND r."status" = ${ReportStatus._STATUS_TODO})
             OR r."campaign_id" = ${q.campaignId}::uuid)
      GROUP BY 1`;
  },

  /** 100 m cells with reports or cleanups in the radius, grouped by the area holding their centre. */
  async historyByArea(q: AreaQuery): Promise<GridHistoryRow[]> {
    return prisma.$queryRaw<GridHistoryRow[]>`
      SELECT a."cellKey", a."lastCleanedAt", a."submittedCount", a."cleanupCount",
             ST_Y(c.pt) AS "centerLat", ST_X(c.pt) AS "centerLng"
      FROM (
        SELECT grid_cell_key(g."center_lat", g."center_lng", ${q.gridSizeM}::int) AS "cellKey",
               max(g."last_cleaned_at") AS "lastCleanedAt",
               sum(g."submitted_count")::int AS "submittedCount",
               sum(g."cleanup_count")::int AS "cleanupCount"
        FROM "grid_cells" g
        WHERE g."grid_size_m" = ${GRID_SIZE_M}
          AND (g."submitted_count" > 0 OR g."cleanup_count" > 0)
          AND ST_DWithin(ST_SetSRID(ST_MakePoint(g."center_lng", g."center_lat"), 4326)::geography,
                         ${origin(q)}, ${q.radiusM})
        GROUP BY 1
      ) a
      CROSS JOIN LATERAL (SELECT ${keyCenter(Prisma.sql`a."cellKey"`)} AS pt) c`;
  },

  /** Cells of the run in the radius that are high risk, or are one of `keys`. */
  async riskCells(
    q: AreaQuery,
    version: string,
    highThreshold: number,
    keys: string[],
  ): Promise<RiskCellRow[]> {
    return prisma.$queryRaw<RiskCellRow[]>`
      SELECT "cell_key" AS "cellKey", "risk", "center_lat" AS "centerLat", "center_lng" AS "centerLng"
      FROM "risk_cells"
      WHERE "version" = ${version}
        AND ("risk" >= ${highThreshold} OR "cell_key" = ANY(${keys}::text[]))
        AND ST_DWithin(ST_SetSRID(ST_MakePoint("center_lng", "center_lat"), 4326)::geography,
                       ${origin(q)}, ${q.radiusM})`;
  },

  /** Those of `cellKeys` whose centre lies in an operating area of the organization. */
  async cellsInOperatingAreas(organizationId: string, cellKeys: string[]): Promise<string[]> {
    const rows = await prisma.$queryRaw<{ cellKey: string }[]>`
      SELECT k.key AS "cellKey"
      FROM unnest(${cellKeys}::text[]) AS k(key)
      CROSS JOIN LATERAL (SELECT ${keyCenter(Prisma.sql`k.key`)} AS pt) c
      WHERE area_id_at(ST_Y(c.pt), ST_X(c.pt)) IN (
        SELECT area_id FROM organization_areas WHERE organization_id = ${organizationId}::uuid)`;
    return rows.map((r) => r.cellKey);
  },

  /** Centre of one cell from its key. */
  async cellCenter(cellKey: string): Promise<{ latitude: number; longitude: number }> {
    const [row] = await prisma.$queryRaw<{ latitude: number; longitude: number }[]>`
      SELECT ST_Y(pt) AS latitude, ST_X(pt) AS longitude
      FROM (SELECT ${keyCenter(Prisma.sql`${cellKey}::text`)} AS pt) c`;
    return row;
  },
};
