import { Request, Response, NextFunction } from "express";
import { verifyToken, TokenPayload } from "../utils/jwt.utils";
import { HTTP_STATUS, sendError } from "../constants/http-status";

// Extend Express Request type to include user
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

/**
 * Middleware to authenticate JWT token
 */
export const authenticate = (
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  try {
    // Get token from Authorization header or cookies
    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith("Bearer ")
      ? authHeader.substring(7)
      : req.cookies?.accessToken;

    if (!token) {
      sendError(res, HTTP_STATUS.TOKEN_MISSING);
      return;
    }

    // Verify token
    const decoded = openAdmin(verifyToken(token)); // TEMP-ADMIN-OPEN

    // Attach user to request
    req.user = decoded;

    next();
  } catch (error) {
    sendError(res, HTTP_STATUS.TOKEN_INVALID);
  }
};
