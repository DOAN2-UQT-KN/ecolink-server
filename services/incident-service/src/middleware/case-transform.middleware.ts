import { NextFunction, Request, Response } from "express";
import { keysToCamelCase, keysToSnakeCase, toCamelCase } from "../utils/case-converter";

/**
 * Converts incoming request body keys from snake_case to camelCase.
 */
export const camelCaseRequestBody = (
  req: Request,
  _res: Response,
  next: NextFunction,
): void => {
  if (req.body && typeof req.body === "object") {
    req.body = keysToCamelCase(req.body);
  }

  next();
};

/**
 * Clients send snake_case query names (`waste_type`, `sort_by=created_at`) while most routes read
 * camelCase. Adds the camelCase name next to the original; empty values are left out.
 */
export const camelCaseRequestQuery = (
  req: Request,
  _res: Response,
  next: NextFunction,
): void => {
  for (const [key, value] of Object.entries(req.query)) {
    const camelKey = toCamelCase(key);
    if (camelKey === key || value === "" || req.query[camelKey] !== undefined) continue;
    req.query[camelKey] =
      camelKey === "sortBy" && typeof value === "string" ? toCamelCase(value) : value;
  }

  next();
};

/**
 * Wraps res.json to convert all response payload keys to snake_case.
 */
export const snakeCaseResponseBody = (
  _req: Request,
  res: Response,
  next: NextFunction,
): void => {
  const originalJson = res.json.bind(res);

  res.json = ((body: unknown) =>
    originalJson(keysToSnakeCase(body))) as typeof res.json;

  next();
};
