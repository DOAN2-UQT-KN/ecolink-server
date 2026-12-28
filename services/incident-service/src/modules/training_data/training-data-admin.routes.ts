import { Router } from "express";
import { authenticate } from "../../middleware/auth.middleware";
import { trainingDataAdminController } from "./training-data-admin.controller";

const router = Router();

/**
 * @route   GET /api/v1/admin/training-data
 * @desc    The active training dataset of the trash risk model: counts of each collection step,
 *          stored points and samples, and the mean test AUC of each model.
 * @access  Private (admin)
 */
router.get("/", authenticate, trainingDataAdminController.getActive);

export default router;
