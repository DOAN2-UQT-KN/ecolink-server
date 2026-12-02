import { Router } from "express";
import { authenticate } from "../../middleware/auth.middleware";
import { feedController } from "./feed.controller";

const router = Router();

/**
 * @route   GET /api/v1/feed
 * @desc    Bảng tin (specs/019): posts around the viewer ranked in tiers, with the viewer's state
 *          (voted, saved, shifts held, may vote, own weight, SOS on the way). Cursor paging.
 * @access  Private
 * @query   cursor?, filter? (all|vote|campaign|report|done), lat?, lng? (together), origin? (gps|home), limit? (1..30)
 */
router.get("/", authenticate, ...feedController.getFeed);

export default router;
