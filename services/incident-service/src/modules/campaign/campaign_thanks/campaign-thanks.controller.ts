import { Request, Response } from "express";
import { param, validationResult } from "express-validator";
import { HTTP_STATUS, sendError, sendHttpErrorResponse, sendSuccess } from "../../../constants/http-status";
import { campaignThanksService } from "./campaign-thanks.service";

const handle = (action: "thank" | "unthank") => [
  param("id").isUUID("loose"),
  async (req: Request, res: Response): Promise<void> => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return sendError(res, HTTP_STATUS.VALIDATION_ERROR, { errors: errors.array() });
    if (!req.user?.userId) return sendError(res, HTTP_STATUS.UNAUTHORIZED);
    try {
      const result = await campaignThanksService[action](String(req.params.id), req.user.userId);
      return sendSuccess(res, HTTP_STATUS.OK, result);
    } catch (error) {
      if (sendHttpErrorResponse(res, error)) return;
      throw error;
    }
  },
];

export const campaignThanksController = { thank: handle("thank"), unthank: handle("unthank") };
