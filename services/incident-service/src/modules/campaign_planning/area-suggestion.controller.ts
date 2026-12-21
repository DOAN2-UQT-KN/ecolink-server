import { Request, Response } from "express";
import { body, param, query, validationResult } from "express-validator";
import {
  HTTP_STATUS,
  sendError,
  sendHttpErrorResponse,
  sendSuccess,
} from "../../constants/http-status";
import { areaSuggestionService } from "./area-suggestion.service";

const DEFAULT_RADIUS_KM = 5;
const MAX_RADIUS_KM = 15;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;
/** "size:x:y" as written by grid_cell_key(). */
const CELL_KEY_RE = /^\d+:-?\d+:-?\d+$/;

export const areaSuggestionController = {
  list: [
    query("organizationId").isUUID("loose").withMessage("organizationId must be a valid UUID"),
    query("latitude").isFloat({ min: -90, max: 90 }),
    query("longitude").isFloat({ min: -180, max: 180 }),
    query("radiusKm").optional().isFloat({ gt: 0, max: MAX_RADIUS_KM }),
    query("limit").optional().isInt({ min: 1, max: MAX_LIMIT }),
    query("campaignId").optional().isUUID("loose"),
    async (req: Request, res: Response): Promise<void> => {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return sendError(res, HTTP_STATUS.VALIDATION_ERROR, { errors: errors.array() });
      }
      const userId = req.user?.userId;
      if (!userId) return sendError(res, HTTP_STATUS.UNAUTHORIZED);
      try {
        const result = await areaSuggestionService.list(userId, {
          organizationId: String(req.query.organizationId),
          latitude: Number(req.query.latitude),
          longitude: Number(req.query.longitude),
          radiusKm: req.query.radiusKm ? Number(req.query.radiusKm) : DEFAULT_RADIUS_KM,
          limit: req.query.limit ? Number(req.query.limit) : DEFAULT_LIMIT,
          campaignId: req.query.campaignId ? String(req.query.campaignId) : null,
        });
        sendSuccess(res, HTTP_STATUS.OK, result);
      } catch (error) {
        if (sendHttpErrorResponse(res, error)) return;
        console.error("Area suggestions error:", error);
        sendError(res, HTTP_STATUS.INTERNAL_SERVER_ERROR);
      }
    },
  ],

  record: [
    param("id").isUUID("loose"),
    body("cellKey").isString().matches(CELL_KEY_RE).withMessage("cell_key must look like 250:x:y"),
    async (req: Request, res: Response): Promise<void> => {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return sendError(res, HTTP_STATUS.VALIDATION_ERROR, { errors: errors.array() });
      }
      const userId = req.user?.userId;
      if (!userId) return sendError(res, HTTP_STATUS.UNAUTHORIZED);
      try {
        await areaSuggestionService.record(userId, req.params.id, String(req.body.cellKey));
        sendSuccess(res, HTTP_STATUS.OK, { recorded: true });
      } catch (error) {
        if (sendHttpErrorResponse(res, error)) return;
        console.error("Record area suggestion error:", error);
        sendError(res, HTTP_STATUS.INTERNAL_SERVER_ERROR);
      }
    },
  ],
};
