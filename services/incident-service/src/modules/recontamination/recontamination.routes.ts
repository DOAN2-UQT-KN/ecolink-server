import { Router } from "express";
import { authenticate } from "../../middleware/auth.middleware";
import { recontaminationController } from "./recontamination.controller";

const router = Router();

/**
 * @route   GET /api/v1/campaigns/:id/recontamination
 * @desc    After a completed campaign (UC03): per cleaned 100 m cell, verified reports of the cell made
 *          after the cleanup (until another campaign cleans it again), days to the first one, and the
 *          cell's current risk tier from the active dumpsite-risk run (a relative rank, not a
 *          probability); plus a summary. Read-only, separate from the 72 h result verification.
 * @access  Private (completed campaigns only; 409 otherwise)
 */
router.get("/:id/recontamination", authenticate, ...recontaminationController.getForCampaign);

export default router;
