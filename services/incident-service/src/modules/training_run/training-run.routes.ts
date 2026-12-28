import { Router } from "express";
import { authenticate } from "../../middleware/auth.middleware";
import { requireAdmin, requireTrainingKey, trainingRunController } from "./training-run.controller";

export const adminTrainingRunRouter = Router();
adminTrainingRunRouter.use(authenticate, requireAdmin);

/**
 * @route   GET /api/v1/admin/training-runs
 * @desc    The 10 latest training runs, and whether the server is set up to start one.
 * @access  Private (admin)
 */
adminTrainingRunRouter.get("/", trainingRunController.list);

/**
 * @route   POST /api/v1/admin/training-runs
 * @desc    Train on the active dataset (AWS Fargate). 409 while another run is in progress.
 * @access  Private (admin)
 */
adminTrainingRunRouter.post("/", trainingRunController.start);

/**
 * @route   POST /api/v1/admin/training-runs/:id/activate
 * @desc    Show the scores of this run on the risk map.
 * @access  Private (admin)
 */
adminTrainingRunRouter.post("/:id/activate", trainingRunController.activate);

export const trainingJobRouter = Router();

/**
 * @route   GET /api/v1/training-runs/:id/data
 * @desc    Samples to learn from and cells to score; marks the run as running.
 * @access  Training job (x-training-api-key)
 */
trainingJobRouter.get("/:id/data", requireTrainingKey, trainingRunController.getData);

/**
 * @route   POST /api/v1/training-runs/:id/result
 * @desc    Model scores and the new risk of every cell.
 * @access  Training job (x-training-api-key)
 */
trainingJobRouter.post("/:id/result", requireTrainingKey, trainingRunController.complete);

/**
 * @route   POST /api/v1/training-runs/:id/failure
 * @desc    Marks the run as failed.
 * @access  Training job (x-training-api-key)
 */
trainingJobRouter.post("/:id/failure", requireTrainingKey, trainingRunController.fail);
