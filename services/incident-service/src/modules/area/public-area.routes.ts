import { Router } from "express";
import prisma from "../../config/prisma.client";
import { HTTP_STATUS, sendSuccess } from "../../constants/http-status";

const router = Router();

/**
 * @route   GET /api/v1/areas
 * @desc    The id and name of every area, in Vietnamese order, for choosing operating areas.
 * @access  Public
 */
router.get("/", async (_req, res, next) => {
  try {
    const items = await prisma.area.findMany({ select: { id: true, name: true } });
    items.sort((a, b) => a.name.localeCompare(b.name, "vi"));
    sendSuccess(res, HTTP_STATUS.OK, { items });
  } catch (error) {
    next(error);
  }
});

export default router;
