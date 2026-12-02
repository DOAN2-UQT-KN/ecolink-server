import { Request, Response } from "express";
import { query, validationResult } from "express-validator";
import { HTTP_STATUS, sendError, sendHttpErrorResponse, sendSuccess } from "../../constants/http-status";
import { FEED_DEFAULT_LIMIT, FEED_FILTERS, FEED_MAX_LIMIT, type FeedFilter, type FeedOrigin } from "./feed.dto";
import { feedService } from "./feed.service";

export class FeedController {
  getFeed = [
    query("cursor").optional().isString().isLength({ max: 200 }),
    query("filter").optional().isIn(FEED_FILTERS as unknown as string[]),
    query("lat").optional().isFloat({ min: -90, max: 90 }).toFloat(),
    query("lng").optional().isFloat({ min: -180, max: 180 }).toFloat(),
    query("origin").optional().isIn(["gps", "home"]),
    query("limit").optional().isInt({ min: 1, max: FEED_MAX_LIMIT }).toInt(),

    async (req: Request, res: Response): Promise<void> => {
      const errors = validationResult(req);
      if (!errors.isEmpty()) return sendError(res, HTTP_STATUS.VALIDATION_ERROR, { errors: errors.array() });
      if (!req.user?.userId) return sendError(res, HTTP_STATUS.UNAUTHORIZED);
      const hasLat = req.query.lat !== undefined;
      const hasLng = req.query.lng !== undefined;
      if (hasLat !== hasLng) {
        return sendError(res, HTTP_STATUS.VALIDATION_ERROR.withMessage("lat and lng go together"));
      }
      try {
        const page = await feedService.getPage({
          userId: req.user.userId,
          role: req.user.role,
          lat: hasLat ? Number(req.query.lat) : undefined,
          lng: hasLng ? Number(req.query.lng) : undefined,
          origin: (req.query.origin as FeedOrigin | undefined) ?? "home",
          filter: (req.query.filter as FeedFilter | undefined) ?? "all",
          cursor: req.query.cursor as string | undefined,
          limit: (req.query.limit as number | undefined) ?? FEED_DEFAULT_LIMIT,
        });
        return sendSuccess(res, HTTP_STATUS.OK, page);
      } catch (error) {
        if (sendHttpErrorResponse(res, error)) return;
        throw error;
      }
    },
  ];
}

export const feedController = new FeedController();
