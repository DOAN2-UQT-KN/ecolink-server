import { Request, Response } from "express";
import { HTTP_STATUS, sendError, sendHttpErrorResponse, sendSuccess } from "../../constants/http-status";
import { trainingDataAdminService } from "./training-data-admin.service";

export class TrainingDataAdminController {
  getActive = async (req: Request, res: Response): Promise<void> => {
    // Same rule as the other admin controllers: this service has no role-guard middleware.
    if (!req.user?.userId) return sendError(res, HTTP_STATUS.UNAUTHORIZED);
    if (req.user.role?.toLowerCase() !== "admin") {
      return sendError(res, HTTP_STATUS.FORBIDDEN.withMessage("Only admin can view training data"));
    }
    try {
      return sendSuccess(res, HTTP_STATUS.OK, await trainingDataAdminService.getActive());
    } catch (error) {
      if (sendHttpErrorResponse(res, error)) return;
      throw error;
    }
  };
}

export const trainingDataAdminController = new TrainingDataAdminController();
