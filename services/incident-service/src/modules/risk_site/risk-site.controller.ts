import { Request, Response } from "express";
import { body, query, validationResult } from "express-validator";
import { HTTP_STATUS, sendError, sendHttpErrorResponse, sendSuccess } from "../../constants/http-status";
import { areaIdQuery } from "../area/area-list-filter";
import { FEED_RADIUS_M } from "../feed/feed.dto";
import type { RiskTier } from "../risk_cell/risk-tier";
import { riskSiteService } from "./risk-site.service";

function failedValidation(req: Request, res: Response): boolean {
  const errors = validationResult(req);
  if (errors.isEmpty()) return false;
  sendError(res, HTTP_STATUS.VALIDATION_ERROR, { errors: errors.array() });
  return true;
}

const optionalNumber = (v: unknown) => (v === undefined || v === null || v === "" ? undefined : Number(v));

/** `?tier=high,medium`: levels to return. */
const tierQuery = () => query("tier").optional().matches(/^(high|medium|low)(,(high|medium|low))*$/);
const tiersOf = (req: Request) =>
  req.query.tier === undefined ? undefined : (String(req.query.tier).split(",") as RiskTier[]);

/** Runs the handler and turns an HttpError into its response. */
const handle =
  (fn: (req: Request, res: Response) => Promise<void>) =>
  async (req: Request, res: Response): Promise<void> => {
    if (failedValidation(req, res)) return;
    try {
      await fn(req, res);
    } catch (error) {
      if (sendHttpErrorResponse(res, error)) return;
      // Express 4 does not catch async throws: rethrowing here would kill the process.
      console.error("Risk site error:", error);
      sendError(res, HTTP_STATUS.INTERNAL_SERVER_ERROR);
    }
  };

export class RiskSiteController {
  /** Cells of the active run for the map, high ones by default. Public; a signed-in caller also gets their answers. */
  map = [
    tierQuery(),
    handle(async (req, res) => {
      sendSuccess(res, HTTP_STATUS.OK, await riskSiteService.mapCells(req.user?.userId ?? null, tiersOf(req)));
    }),
  ];

  /** Cells to ask the caller about around a position. */
  near = [
    query("lat").isFloat({ min: -90, max: 90 }).toFloat(),
    query("lng").isFloat({ min: -180, max: 180 }).toFloat(),
    query("radius_m").optional().isInt({ min: 100, max: 3000 }).toInt(),
    tierQuery(),
    handle(async (req, res) => {
      if (!req.user?.userId) return sendError(res, HTTP_STATUS.UNAUTHORIZED);
      const items = await riskSiteService.unansweredNear(
        req.user.userId,
        Number(req.query.lat),
        Number(req.query.lng),
        Number(req.query.radius_m ?? FEED_RADIUS_M.risk),
        tiersOf(req),
      );
      sendSuccess(res, HTTP_STATUS.OK, { items });
    }),
  ];

  /**
   * One answer per user and cell of the active run; sending again changes it. Either `cell_key`
   * (+ optional `version`), or the legacy `lat`/`lng`/`address` of the old map. Bodies arrive camelCased.
   */
  vote = [
    body("verdict").isIn(["yes", "no"]),
    body("cellKey").optional().isString().trim().isLength({ min: 1, max: 48 }),
    body("version").optional().isString().trim().isLength({ min: 1, max: 40 }),
    body("lat").if(body("cellKey").not().exists()).isFloat({ min: -90, max: 90 }).toFloat(),
    body("lng").if(body("cellKey").not().exists()).isFloat({ min: -180, max: 180 }).toFloat(),
    body("address").optional().isString().trim().isLength({ min: 1, max: 255 }),
    body("observerLat").optional({ values: "null" }).isFloat({ min: -90, max: 90 }).toFloat(),
    body("observerLng").optional({ values: "null" }).isFloat({ min: -180, max: 180 }).toFloat(),
    handle(async (req, res) => {
      if (!req.user?.userId) return sendError(res, HTTP_STATUS.UNAUTHORIZED);
      const b = req.body;
      const result = await riskSiteService.vote({
        userId: req.user.userId,
        verdict: b.verdict,
        cellKey: b.cellKey,
        version: b.version,
        lat: optionalNumber(b.lat),
        lng: optionalNumber(b.lng),
        address: b.address,
        observerLat: optionalNumber(b.observerLat),
        observerLng: optionalNumber(b.observerLng),
      });
      sendSuccess(res, HTTP_STATUS.OK, result);
    }),
  ];

  requestVerification = [
    body("cellKey").isString().trim().isLength({ min: 1, max: 48 }),
    body("organizationId").isUUID(),
    handle(async (req, res) => {
      if (!req.user?.userId) return sendError(res, HTTP_STATUS.UNAUTHORIZED);
      const item = await riskSiteService.requestVerification({
        userId: req.user.userId,
        organizationId: String(req.body.organizationId),
        cellKey: String(req.body.cellKey),
      });
      sendSuccess(res, HTTP_STATUS.OK, item);
    }),
  ];

  listVerificationRequests = [
    query("organization_id").isUUID(),
    handle(async (req, res) => {
      if (!req.user?.userId) return sendError(res, HTTP_STATUS.UNAUTHORIZED);
      const result = await riskSiteService.listVerificationRequests({
        userId: req.user.userId,
        organizationId: String(req.query.organization_id),
      });
      sendSuccess(res, HTTP_STATUS.OK, result);
    }),
  ];

  /** Admin only; the route checks that before this validation. */
  effectiveness = [
    query("version").optional().isString().isLength({ min: 1, max: 40 }),
    handle(async (req, res) => {
      const version = req.query.version === undefined ? undefined : String(req.query.version);
      sendSuccess(res, HTTP_STATUS.OK, await riskSiteService.effectiveness(version));
    }),
  ];

  adminList = [
    query("page").optional().isInt({ min: 1 }).toInt(),
    query("limit").optional().isInt({ min: 1, max: 100 }).toInt(),
    areaIdQuery(),
    handle(async (req, res) => {
      if (!req.user?.userId) return sendError(res, HTTP_STATUS.UNAUTHORIZED);
      if (req.user.role?.toLowerCase() !== "admin") {
        return sendError(res, HTTP_STATUS.FORBIDDEN.withMessage("Only admin can view risk site votes"));
      }
      const result = await riskSiteService.listForAdmin({
        page: Number(req.query.page ?? 1),
        limit: Number(req.query.limit ?? 20),
        areaId: req.query.area_id === undefined ? undefined : Number(req.query.area_id),
      });
      sendSuccess(res, HTTP_STATUS.OK, result);
    }),
  ];
}

export const riskSiteController = new RiskSiteController();
