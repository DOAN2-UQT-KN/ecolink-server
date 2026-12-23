import type { NextFunction, Request, Response } from "express";
import { query } from "express-validator";
import { HTTP_STATUS, sendError } from "../../constants/http-status";
import { isPlatformAdmin } from "../campaign/campaign-access.service";
import { vietnamMonthStart } from "./area-rules";
import { areaRepository, type AreaFilter } from "./area.repository";

const PARAMS = ["area_id", "area_view", "month"];

/** `area_id` of a list: optional, an existing area. */
export const areaIdQuery = () =>
  query("area_id")
    .optional()
    .not()
    .isArray()
    .bail()
    .isInt({ min: 1, max: 2147483647 })
    .bail()
    .custom(async (id) => {
      if (!(await areaRepository.area(Number(id)))) throw new Error("Area not found");
    });

/**
 * Guard and validators of `area_id`, `area_view` and `month` on an admin list. They go before the list's
 * own validators, so a non-admin learns nothing. `month` is allowed only with `monthView`.
 */
const areaFilterParams = (views: AreaFilter["view"][], monthView: AreaFilter["view"]) => [
  (req: Request, res: Response, next: NextFunction): void => {
    const used = PARAMS.some((p) => req.query[p] !== undefined);
    if (used && !isPlatformAdmin(req.user?.role)) return sendError(res, HTTP_STATUS.FORBIDDEN);
    next();
  },
  areaIdQuery(),
  query("area_view")
    .optional()
    .not()
    .isArray()
    .isIn(views)
    .custom((_view, { req }) => req.query?.area_id !== undefined)
    .withMessage(`area_view must be one of ${views.join(", ")} and needs area_id`),
  query("month")
    .optional()
    .not()
    .isArray()
    .matches(/^20\d\d-(0[1-9]|1[0-2])$/)
    .custom((_month, { req }) => req.query?.area_view === monthView)
    .withMessage(`month must be YYYY-MM and needs area_view=${monthView}`),
];

export const reportAreaParams = areaFilterParams(["awaiting", "approved", "unhandled", "verified"], "verified");
export const campaignAreaParams = areaFilterParams(["upcoming", "cleaned"], "cleaned");

/** The validated area filter of a request, if it has one. */
export function areaFilterOf(req: Request): AreaFilter | undefined {
  if (req.query.area_id === undefined) return undefined;
  const [year, month] = String(req.query.month ?? "").split("-").map(Number);
  return {
    areaId: Number(req.query.area_id),
    view: req.query.area_view as AreaFilter["view"],
    period: month ? { from: vietnamMonthStart(year, month - 1), to: vietnamMonthStart(year, month) } : undefined,
  };
}
