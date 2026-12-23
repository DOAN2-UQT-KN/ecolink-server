import { NextFunction, Request, Response } from "express";
import { body, param, query, validationResult } from "express-validator";
import { HTTP_STATUS, sendError, sendHttpErrorResponse, sendSuccess } from "../../constants/http-status";
import { areaService } from "./area.service";

/** Runs the handler and turns an HttpError into its response. */
const handle =
  (fn: (req: Request, res: Response) => Promise<void>) =>
  async (req: Request, res: Response): Promise<void> => {
    try {
      await fn(req, res);
    } catch (error) {
      if (sendHttpErrorResponse(res, error)) return;
      // Message only: the error object may carry resident ids or a polygon.
      console.error("Admin area error:", error instanceof Error ? error.message : "unknown");
      sendError(res, HTTP_STATUS.INTERNAL_SERVER_ERROR);
    }
  };

const validate = (req: Request, res: Response, next: NextFunction): void => {
  const errors = validationResult(req);
  if (errors.isEmpty()) return next();
  sendError(res, HTTP_STATUS.VALIDATION_ERROR, { errors: errors.array() });
};

const areaId = param("areaId").isInt({ min: 1, max: 2147483647 });
// A repeated query key is refused, not read as its first value.
const limit = query("limit").optional().not().isArray().isInt({ min: 1, max: 100 });

/** `:areaId`, `page` and `limit` of a page list. */
const pageList = [areaId, query("page").optional().not().isArray().isInt({ min: 1, max: 1_000_000 }), limit, validate];

/** `:areaId`, `cursor` and `limit` of a cursor list. */
const cursorList = [areaId, query("cursor").optional().isString(), limit, validate];

/** Length of a history period, in calendar months. */
const months = query("months").optional().not().isArray().isIn(["3", "6", "12", "24"]);
const monthsOf = (req: Request) => Number(req.query.months ?? 12);

const pageArgs = (req: Request): [number, number, number] => [
  Number(req.params.areaId),
  Number(req.query.page ?? 1),
  Number(req.query.limit ?? 20),
];

/** HTTP handlers of /api/v1/admin/areas. */
export const areaController = {
  overview: handle(async (_req, res) => {
    sendSuccess(res, HTTP_STATUS.OK, await areaService.overview());
  }),

  reports: [
    ...pageList,
    handle(async (req, res) => {
      sendSuccess(res, HTTP_STATUS.OK, await areaService.reports(...pageArgs(req)));
    }),
  ],

  organizations: [
    ...pageList,
    handle(async (req, res) => {
      sendSuccess(res, HTTP_STATUS.OK, await areaService.organizations(...pageArgs(req)));
    }),
  ],

  supportRequests: [
    ...cursorList,
    handle(async (req, res) => {
      const data = await areaService.supportRequests(
        Number(req.params.areaId),
        req.query.cursor as string | undefined,
        Number(req.query.limit ?? 20),
      );
      sendSuccess(res, HTTP_STATUS.OK, data);
    }),
  ],

  sendSupportRequests: [
    areaId,
    body("organizationIds").isArray({ min: 1, max: 100 }),
    body("organizationIds.*").isString().bail().isUUID("loose").toLowerCase(),
    body("organizationIds").custom((ids) => !Array.isArray(ids) || new Set(ids).size === ids.length),
    body("note")
      .optional({ values: "null" })
      .isString()
      .bail()
      .trim()
      // Code points, as VARCHAR(500) counts them.
      .custom((note: string) => [...note].length <= 500),
    validate,
    handle(async (req, res) => {
      const data = await areaService.sendSupportRequests(
        Number(req.params.areaId),
        req.body.organizationIds,
        req.body.note || null,
        req.user!.userId,
      );
      sendSuccess(res, HTTP_STATUS.CREATED, data);
    }),
  ],

  history: [
    areaId,
    months,
    validate,
    handle(async (req, res) => {
      sendSuccess(res, HTTP_STATUS.OK, await areaService.history(Number(req.params.areaId), monthsOf(req)));
    }),
  ],

  cleanups: [
    months,
    ...cursorList,
    handle(async (req, res) => {
      const data = await areaService.cleanups(
        Number(req.params.areaId),
        monthsOf(req),
        req.query.cursor as string | undefined,
        Number(req.query.limit ?? 20),
      );
      sendSuccess(res, HTTP_STATUS.OK, data);
    }),
  ],

  riskCells: [
    areaId,
    validate,
    handle(async (req, res) => {
      sendSuccess(res, HTTP_STATUS.OK, await areaService.riskCells(Number(req.params.areaId)));
    }),
  ],

  verification: [
    areaId,
    validate,
    handle(async (req, res) => {
      sendSuccess(res, HTTP_STATUS.OK, await areaService.verification(Number(req.params.areaId)));
    }),
  ],

  sendVerificationInvitation: [
    areaId,
    validate,
    handle(async (req, res) => {
      const data = await areaService.sendVerificationInvitation(Number(req.params.areaId), req.user!.userId);
      sendSuccess(res, HTTP_STATUS.CREATED, data);
    }),
  ],

  campaigns: [
    ...pageList,
    handle(async (req, res) => {
      sendSuccess(res, HTTP_STATUS.OK, await areaService.campaigns(...pageArgs(req)));
    }),
  ],
};
