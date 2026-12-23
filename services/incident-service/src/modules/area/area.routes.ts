import { Router } from "express";
import { authenticate, requireAdmin } from "../../middleware/auth.middleware";
import { areaController } from "./area.controller";

const router = Router();

// Before every route, so one added later is admin-only by default.
router.use(authenticate, requireAdmin);

/**
 * @route   GET /api/v1/admin/areas
 * @desc    Every area with a forecast spot, report or campaign: risk level, unhandled reports, upcoming
 *          campaigns and the suggested action, most urgent first; and the counts outside all areas.
 * @access  Private (admin)
 */
router.get("/", areaController.overview);

/**
 * @route   GET /api/v1/admin/areas/:areaId/reports
 * @desc    Unhandled reports of one area, oldest first. Query: page, limit (max 100).
 * @access  Private (admin)
 */
router.get("/:areaId/reports", areaController.reports);

/**
 * @route   GET /api/v1/admin/areas/:areaId/campaigns
 * @desc    Upcoming campaigns of one area. Query: page, limit (max 100).
 * @access  Private (admin)
 */
router.get("/:areaId/campaigns", areaController.campaigns);

/**
 * @route   GET /api/v1/admin/areas/:areaId/organizations
 * @desc    Every organization that can be notified: registered in the area first, then by distance to their
 *          nearest operating area, those without areas last. Query: page, limit (max 100).
 * @access  Private (admin)
 */
router.get("/:areaId/organizations", areaController.organizations);

/**
 * @route   GET /api/v1/admin/areas/:areaId/support-requests
 * @desc    Support requests sent for one area, newest first. Query: cursor, limit (max 100).
 * @access  Private (admin)
 */
router.get("/:areaId/support-requests", areaController.supportRequests);

/**
 * @route   POST /api/v1/admin/areas/:areaId/support-requests
 * @desc    Ask the owners of any listed organizations to support the area, once per 7 days each. Body:
 *          organization_ids (1 to 100), note (max 500). 409 AREA_SUPPORT_NOT_SENT when none was sent.
 * @access  Private (admin)
 */
router.post("/:areaId/support-requests", areaController.sendSupportRequests);

/**
 * @route   GET /api/v1/admin/areas/:areaId/risk-cells
 * @desc    High and medium cells of the active forecast in one area, for its map: centre, tier and what
 *          is known about each (has_trash, no_trash, disputed, unanswered). Not paged.
 * @access  Private (admin)
 */
router.get("/:areaId/risk-cells", areaController.riskCells);

/**
 * @route   GET /api/v1/admin/areas/:areaId/verification
 * @desc    High forecast spots of one area by verification result, why an invitation is unavailable,
 *          and the last invitation.
 * @access  Private (admin)
 */
router.get("/:areaId/verification", areaController.verification);

/**
 * @route   POST /api/v1/admin/areas/:areaId/verification-invitations
 * @desc    Invite residents within 5 km to check the area's open High spots, once per 7 days. No body.
 *          409 AREA_NO_SPOT_TO_VERIFY or AREA_INVITE_COOLDOWN; 503 RESIDENT_LOOKUP_UNAVAILABLE.
 * @access  Private (admin)
 */
router.post("/:areaId/verification-invitations", areaController.sendVerificationInvitation);

/**
 * @route   GET /api/v1/admin/areas/:areaId/history
 * @desc    Verified reports and cleanups of one area per Vietnam calendar month, oldest first, zero-filled.
 *          Query: months (3, 6, 12 or 24, default 12), counted back from the current month.
 * @access  Private (admin)
 */
router.get("/:areaId/history", areaController.history);

/**
 * @route   GET /api/v1/admin/areas/:areaId/cleanups
 * @desc    Cleanups of one area, one per campaign shift, newest first; outcome and report count cover
 *          only this area's cells. Query: months (as for history), cursor, limit (max 100).
 * @access  Private (admin)
 */
router.get("/:areaId/cleanups", areaController.cleanups);

export default router;
