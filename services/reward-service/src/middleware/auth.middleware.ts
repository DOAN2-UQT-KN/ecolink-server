import { Request, Response, NextFunction } from "express";
import { verifyToken, TokenPayload } from "../utils/jwt.utils";
import { HTTP_STATUS, sendError } from "../constants/http-status";

declare global {
  namespace Express {
    interface Request {
      user?: TokenPayload;
    }
  }
}

/** TEMP-ADMIN-OPEN: remove before release. Local only: every signed-in user counts as admin. */
const openAdmin = (user: TokenPayload): TokenPayload =>
  process.env.ADMIN_CHECK_OFF === "true" && process.env.NODE_ENV !== "production"
    ? { ...user, role: "ADMIN" }
    : user;

export const authenticate = (
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  try {
    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith("Bearer ")
      ? authHeader.substring(7)
      : req.cookies?.accessToken;

    if (!token) {
      sendError(res, HTTP_STATUS.TOKEN_MISSING);
      return;
    }

    req.user = openAdmin(verifyToken(token)); // TEMP-ADMIN-OPEN
    next();
  } catch {
    sendError(res, HTTP_STATUS.TOKEN_INVALID);
  }
};

/**
 * Sets `req.user` when a valid Bearer/cookie token is present; otherwise continues
 * without `req.user` (invalid or missing token does not fail the request).
 */
export const tryAuthenticate = (
  req: Request,
  _res: Response,
  next: NextFunction,
): void => {
  try {
    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith("Bearer ")
      ? authHeader.substring(7)
      : req.cookies?.accessToken;

    if (!token) {
      next();
      return;
    }

    req.user = openAdmin(verifyToken(token)); // TEMP-ADMIN-OPEN
    next();
  } catch {
    next();
  }
};
