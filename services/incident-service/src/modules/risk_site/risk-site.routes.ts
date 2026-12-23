import { Router } from "express";
import { authenticate, optionalAuthenticate, requireAdmin } from "../../middleware/auth.middleware";
import { riskSiteController } from "./risk-site.controller";

const router = Router();

/**
 * @route   GET /api/v1/risk-sites
 * @desc    Cells of the active dumpsite-risk run, for the map: cell_key, latitude, longitude (cell
 *          centre), tier, and my_verdict when signed in. Never the raw score. Query: tier, a comma list
 *          of high, medium, low (default high).
 * @access  Public
 */
router.get("/", optionalAuthenticate, riskSiteController.map);

/**
 * @route   GET /api/v1/risk-sites/near
 * @desc    Cells to ask the caller about around lat/lng (radius_m, default 1000): cells an organization
 *          asked to check, high cells, and a small sample of other cells, nearest first, at most 5.
 *          Cells the caller already answered in this run are left out. With tier (as above), the
 *          nearest cells of those levels, requested ones first, and no sample.
 * @access  Private
 */
router.get("/near", authenticate, riskSiteController.near);

/**
 * @route   POST /api/v1/risk-sites/votes
 * @desc    Say whether a cell has trash. Body: cell_key (+ version), or legacy lat, lng, address;
 *          verdict ("yes" | "no"); observer_lat, observer_lng when the user shares their position.
 *          One answer per user and cell of a run; sending again changes it. Never creates a report.
 * @access  Private
 */
router.post("/votes", authenticate, riskSiteController.vote);

/**
 * @route   POST /api/v1/risk-sites/verification-requests
 * @desc    An organization asks people near a cell to check it (UC02). Body: cell_key, organization_id.
 *          Needs CAMPAIGN_CREATE in that organization. Asking again returns the existing request.
 * @access  Private
 */
router.post("/verification-requests", authenticate, riskSiteController.requestVerification);

/**
 * @route   GET /api/v1/risk-sites/verification-requests
 * @desc    An organization's requests in the active run, with yes/no counts, status and open flag.
 *          Query: organization_id. Members only.
 * @access  Private
 */
router.get("/verification-requests", authenticate, riskSiteController.listVerificationRequests);

export const adminRiskSiteRouter = Router();

/**
 * @route   GET /api/v1/admin/risk-sites
 * @desc    Per run and cell: how many people said "trash" / "none", the status that gives, the raw
 *          score, the tier the cell was asked in, reports created from it, and its area (null outside
 *          all). Query: area_id, page, limit.
 * @access  Private (admin)
 */
adminRiskSiteRouter.get("/", authenticate, riskSiteController.adminList);

/**
 * @route   GET /api/v1/admin/risk-sites/effectiveness
 * @desc    How a published run compares with verified reports, its own spots and on-site answers, per
 *          level; a share is null under min_records. Query: version (default: active, else newest).
 * @access  Private (admin)
 */
adminRiskSiteRouter.get("/effectiveness", authenticate, requireAdmin, riskSiteController.effectiveness);

export default router;
