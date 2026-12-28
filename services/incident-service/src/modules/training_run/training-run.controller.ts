import { timingSafeEqual } from "node:crypto";
import { NextFunction, Request, Response } from "express";
import { body, param, validationResult } from "express-validator";
import { HTTP_STATUS, sendError, sendHttpErrorResponse, sendSuccess } from "../../constants/http-status";
import { trainingJobKey } from "./fargate.client";
import { trainingRunService } from "./training-run.service";

const runId = param("id").isUUID();
const isScore = (n: unknown) => typeof n === "number" && n >= 0 && n <= 1;

/** Same rule as the other admin controllers: this service has no role-guard middleware. */
export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.user?.userId) return sendError(res, HTTP_STATUS.UNAUTHORIZED);
  if (req.user.role?.toLowerCase() !== "admin") {
    return sendError(res, HTTP_STATUS.FORBIDDEN.withMessage("Only admin can train the model"));
  }
  next();
}

/** The training job signs its calls with the key of its own run, not with a user or internal service key. */
export function requireTrainingKey(req: Request, res: Response, next: NextFunction): void {
  const expected = Buffer.from(trainingJobKey(req.params.id));
  const provided = Buffer.from(req.header("x-training-api-key") ?? "");
  if (expected.length === 0 || expected.length !== provided.length || !timingSafeEqual(expected, provided)) {
    return sendError(res, HTTP_STATUS.UNAUTHORIZED.withMessage("Invalid training API key"));
  }
  next();
}

/** Validates, runs the action and answers with its result. */
function handle(action: (req: Request) => Promise<unknown>, status = HTTP_STATUS.OK) {
  return async (req: Request, res: Response): Promise<void> => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return sendError(res, HTTP_STATUS.VALIDATION_ERROR, { errors: errors.array().slice(0, 5) });
    try {
      return sendSuccess(res, status, (await action(req)) ?? null);
    } catch (error) {
      if (sendHttpErrorResponse(res, error)) return;
      throw error;
    }
  };
}

export const trainingRunController = {
  list: handle(() => trainingRunService.list()),
  start: handle((req) => trainingRunService.start(req.user!.userId), HTTP_STATUS.CREATED),
  activate: [runId, handle((req) => trainingRunService.activate(req.params.id))],

  getData: [runId, handle((req) => trainingRunService.getData(req.params.id))],
  complete: [
    runId,
    body("bestModel").isString().isLength({ min: 1, max: 30 }),
    body("params").isString().isLength({ max: 500 }),
    body("metrics").isArray({ min: 1, max: 20 }),
    body("metrics.*.model").isString(),
    body("metrics.*.aucVal").custom(isScore),
    body("metrics.*.aucTest").custom(isScore),
    body("cells")
      .isArray()
      .custom((cells: unknown[]) =>
        cells.every((c) => Array.isArray(c) && c.length === 2 && typeof c[0] === "string" && isScore(c[1])),
      ),
    handle((req) => trainingRunService.complete(req.params.id, req.body)),
  ],
  fail: [
    runId,
    body("error").isString().isLength({ min: 1, max: 1000 }),
    handle((req) => trainingRunService.fail(req.params.id, req.body.error)),
  ],
};
