import type { NextFunction, Request, Response } from "express";
import { HTTP_STATUS, sendError } from "../constants/http-status";

/** For `/:id` routes about one user: that user, or an admin. */
export const requireSelfOrAdmin = (
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  if (req.user?.userId !== req.params.id && req.user?.role?.toLowerCase() !== "admin") {
    sendError(res, HTTP_STATUS.FORBIDDEN.withMessage("You can only change your own account"));
    return;
  }
  next();
};
