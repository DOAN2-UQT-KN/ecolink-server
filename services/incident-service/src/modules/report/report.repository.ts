import { PrismaClient, Prisma, WasteType } from "@prisma/client";
import prisma from "../../config/prisma.client";
import { ReportEntity } from "./report.entity";
import { ReportSearchWithScope } from "./report.dto";
import { MODERATION_ORDER_BY, MODERATION_TAB_FILTER } from "../verification/moderation-filter";
import { GlobalStatus, ReportStatus } from "../../constants/status.enum";

/** Report row including non-deleted media links (for list/search responses). */
export type ReportWithMediaFiles = Prisma.ReportGetPayload<{
  include: {
    reportMediaFiles: { where: { deletedAt: null } };
  };
}>;

/** The filter's CSV ("household,construction") as waste types; a report matches when it has any of them. */
const parseWasteTypes = (csv: string): WasteType[] =>
  Object.values(WasteType).filter((type) => csv.toUpperCase().split(",").includes(type));

export class ReportRepository {
  private prisma: PrismaClient;

  constructor() {
    this.prisma = prisma;
  }

  async create(data: Prisma.ReportCreateInput): Promise<ReportEntity> {
    return this.prisma.report.create({ data });
  }

  async findById(id: string): Promise<ReportEntity | null> {
    return this.prisma.report.findFirst({
      where: { id, deletedAt: null },
    });
  }

  async findByIdWithRelations(id: string) {
    return this.prisma.report.findFirst({
      where: { id, deletedAt: null },
      include: {
        reportMediaFiles: {
          where: { deletedAt: null },
        },
        campaign: {
          include: {
            campaignManagers: {
              where: { deletedAt: null },
            },
          },
        },
      },
    });
  }

  async findManyByIdsWithRelations(ids: string[]) {
    if (ids.length === 0) {
      return [];
    }
    return this.prisma.report.findMany({
      where: { id: { in: ids }, deletedAt: null },
      include: {
        reportMediaFiles: {
          where: { deletedAt: null },
        },
        campaign: {
          include: {
            campaignManagers: {
              where: { deletedAt: null },
            },
          },
        },
      },
    });
  }

  async update(
    id: string,
    data: Prisma.ReportUpdateInput,
  ): Promise<ReportEntity> {
    return this.prisma.report.update({
      where: { id },
      data,
    });
  }

  async softDelete(id: string): Promise<ReportEntity> {
    return this.prisma.report.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
  }

  async findAll(): Promise<ReportEntity[]> {
    return this.prisma.report.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: "desc" },
    });
  }

  /** All non-deleted reports with lifecycle status `GlobalStatus._STATUS_ACTIVE` (no pagination). */
  async findAllToDo(): Promise<ReportWithMediaFiles[]> {
    return this.prisma.report.findMany({
      where: {
        deletedAt: null,
        status: GlobalStatus._STATUS_TODO,
      },
      orderBy: { createdAt: "desc" },
      include: {
        reportMediaFiles: {
          where: { deletedAt: null },
        },
      },
    });
  }

  async markReportAsDone(
    id: string,
    client: Prisma.TransactionClient = this.prisma,
  ): Promise<ReportEntity> {
    return client.report.update({
      where: { id },
      data: {
        status: ReportStatus._STATUS_COMPLETED,
      },
    });
  }

  async search(
    query: ReportSearchWithScope,
  ): Promise<{ reports: ReportWithMediaFiles[]; total: number }> {
    const page = query.page || 1;
    const limit = query.limit || 10;
    const skip = (page - 1) * limit;

    const where: Prisma.ReportWhereInput = {
      deletedAt: null,
    };

    if (query.scopedUserId) {
      where.userId = query.scopedUserId;
    }

    // Search filter
    if (query.search) {
      where.OR = [
        { title: { contains: query.search, mode: "insensitive" } },
        { titleVi: { contains: query.search, mode: "insensitive" } },
        { titleEn: { contains: query.search, mode: "insensitive" } },
        { description: { contains: query.search, mode: "insensitive" } },
        { descriptionVi: { contains: query.search, mode: "insensitive" } },
        { descriptionEn: { contains: query.search, mode: "insensitive" } },
      ];
    }

    // Moderation filter (admin, specs/008) replaces the status filter and the sort.
    if (query.moderation) {
      Object.assign(where, MODERATION_TAB_FILTER[query.moderation]);
    } else if (query.statuses && query.statuses.length > 0) {
      // Status filter: `statuses` (IN) takes precedence over legacy single `status`
      where.status = { in: query.statuses };
    } else if (query.status) {
      where.status = query.status;
    }

    // Waste type filter
    if (query.wasteType) {
      where.wasteTypes = { hasSome: parseWasteTypes(query.wasteType) };
    }

    if (query.condition) {
      where.condition = query.condition;
    }

    // Severity level filter
    if (query.severityLevel !== undefined) {
      where.severityLevel = query.severityLevel;
    }

    // Build orderBy
    let orderBy: Prisma.ReportOrderByWithRelationInput | Prisma.ReportOrderByWithRelationInput[] = {
      createdAt: "desc",
    };
    if (query.moderation) {
      orderBy = MODERATION_ORDER_BY;
    } else if (query.sortBy === "severityLevel") {
      orderBy = { severityLevel: query.sortOrder || "desc" };
    } else if (query.sortBy === "createdAt") {
      orderBy = { createdAt: query.sortOrder || "desc" };
    }
    // Note: Distance sorting requires raw query with PostGIS

    const [reports, total] = await Promise.all([
      this.prisma.report.findMany({
        where,
        orderBy,
        skip,
        take: limit,
        include: {
          reportMediaFiles: {
            where: { deletedAt: null },
          },
        },
      }),
      this.prisma.report.count({ where }),
    ]);

    return { reports, total };
  }

  /**
   * Search reports with distance calculation using raw SQL (PostGIS)
   * This is more complex but enables true geospatial queries
   */
  async searchWithDistance(
    userLat: number,
    userLng: number,
    query: ReportSearchWithScope,
  ): Promise<{
    reports: (ReportWithMediaFiles & { distance: number })[];
    total: number;
  }> {
    const page = query.page || 1;
    const limit = query.limit || 10;
    const offset = (page - 1) * limit;
    const maxDistance = query.maxDistance || 50000; // Default 50km

    // Build WHERE conditions
    const conditions: string[] = ["deleted_at IS NULL"];
    const params: any[] = [userLng, userLat, maxDistance];
    let paramIndex = 4;

    if (query.search) {
      conditions.push(
        `(${["title", "title_vi", "title_en", "description", "description_vi", "description_en"]
          .map((column) => `${column} ILIKE $${paramIndex}`)
          .join(" OR ")})`,
      );
      params.push(`%${query.search}%`);
      paramIndex++;
    }

    if (query.statuses && query.statuses.length > 0) {
      const placeholders = query.statuses
        .map((_, i) => `$${paramIndex + i}`)
        .join(", ");
      conditions.push(`status IN (${placeholders})`);
      params.push(...query.statuses);
      paramIndex += query.statuses.length;
    } else if (query.status) {
      conditions.push(`status = $${paramIndex}`);
      params.push(query.status);
      paramIndex++;
    }

    if (query.wasteType) {
      conditions.push(`waste_types::text[] && $${paramIndex}::text[]`);
      params.push(parseWasteTypes(query.wasteType));
      paramIndex++;
    }

    if (query.condition) {
      conditions.push(`condition = $${paramIndex}`);
      params.push(query.condition);
      paramIndex++;
    }

    if (query.severityLevel !== undefined) {
      conditions.push(`severity_level = $${paramIndex}`);
      params.push(query.severityLevel);
      paramIndex++;
    }

    if (query.scopedUserId) {
      conditions.push(`user_id = $${paramIndex}`);
      params.push(query.scopedUserId);
      paramIndex++;
    }

    const whereClause = conditions.join(" AND ");
    const sortOrder = query.sortOrder === "asc" ? "ASC" : "DESC";

    let orderByClause = "distance ASC";
    if (query.sortBy === "severityLevel") {
      orderByClause = `severity_level ${sortOrder}`;
    } else if (query.sortBy === "createdAt") {
      orderByClause = `created_at ${sortOrder}`;
    }

    // Query with distance calculation
    const reports = await this.prisma.$queryRawUnsafe<
      (ReportEntity & { distance: number })[]
    >(
      `
            SELECT 
                id,
                user_id as "userId",
                title,
                description,
                waste_type as "wasteType",
                category::text as category,
                waste_types::text[] as "wasteTypes",
                severity_level as "severityLevel",
                condition,
                latitude,
                longitude,
                detail_address as "detailAddress",
                status,
                is_verify as "isVerify",
                reject_reason as "rejectReason",
                ai_verified as "aiVerified",
                ai_recommendation as "aiRecommendation",
                duplicate_verification as "duplicateVerification",
                created_at as "createdAt",
                updated_at as "updatedAt",
                deleted_at as "deletedAt",
                ST_Distance(
                    location,
                    ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography
                ) as distance
            FROM reports
            WHERE ${whereClause}
                AND location IS NOT NULL
                AND ST_DWithin(
                    location,
                    ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography,
                    $3
                )
            ORDER BY ${orderByClause}
            LIMIT ${limit} OFFSET ${offset}
        `,
      ...params,
    );

    // Count query
    const countResult = await this.prisma.$queryRawUnsafe<[{ count: bigint }]>(
      `
            SELECT COUNT(*) as count
            FROM reports
            WHERE ${whereClause}
                AND location IS NOT NULL
                AND ST_DWithin(
                    location,
                    ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography,
                    $3
                )
        `,
      ...params,
    );

    const total = Number(countResult[0].count);
    if (reports.length === 0) {
      return { reports: [], total };
    }

    const withMedia = await this.prisma.report.findMany({
      where: { id: { in: reports.map((r) => r.id) } },
      include: {
        reportMediaFiles: {
          where: { deletedAt: null },
        },
      },
    });
    const byId = new Map(withMedia.map((r) => [r.id, r]));
    const reportsWithMedia = reports.map((r) => {
      const full = byId.get(r.id);
      if (!full) {
        throw new Error(`Report ${r.id} missing after distance search`);
      }
      return { ...full, distance: r.distance };
    });

    return {
      reports: reportsWithMedia,
      total,
    };
  }

  /**
   * Distinct `user_id` from non-deleted reports that have coordinates within
   * `radiusMeters` of the given point (WGS84, geography distance).
   */
  async findDistinctReporterUserIdsNearPoint(
    longitude: number,
    latitude: number,
    radiusMeters: number,
  ): Promise<string[]> {
    const rows = await this.prisma.$queryRawUnsafe<{ userId: string }[]>(
      `
            SELECT DISTINCT user_id as "userId"
            FROM reports
            WHERE deleted_at IS NULL
              AND user_id IS NOT NULL
              AND location IS NOT NULL
              AND ST_DWithin(
                  location,
                  ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography,
                  $3
              )
        `,
      longitude,
      latitude,
      radiusMeters,
    );
    return rows.map((r) => r.userId).filter(Boolean);
  }
}

// Singleton instance
export const reportRepository = new ReportRepository();
