import { Request, Response } from "express";
import { param, validationResult } from "express-validator";
import { HTTP_STATUS, sendError, sendHttpErrorResponse, sendSuccess } from "../../constants/http-status";
import { recontaminationService } from "./recontamination.service";

export const recontaminationController = {
  getForCampaign: [
    param("id").isUUID("loose"),
    async (req: Request, res: Response): Promise<void> => {
      const errors = validationResult(req);
      if (!errors.isEmpty()) return sendError(res, HTTP_STATUS.VALIDATION_ERROR, { errors: errors.array() });
      try {
        const view = await recontaminationService.forCampaign(String(req.params.id), {
          withScores: req.user?.role?.toLowerCase() === "admin",
        });
        return sendSuccess(res, HTTP_STATUS.OK, view);
      } catch (error) {
        if (sendHttpErrorResponse(res, error)) return;
        throw error;
      }
    },
  ],
};
