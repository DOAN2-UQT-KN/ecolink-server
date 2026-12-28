import { Prisma, type TrainingRun } from "@prisma/client";
import prisma from "../../config/prisma.client";
import { HttpError, HTTP_STATUS } from "../../constants/http-status";
import { dispatchTraining, isTrainingConfigured } from "./github-actions.client";

/** The job stops itself after 20 minutes; a run still open after this never got an answer. */
const STALE_MS = 30 * 60_000;
const OPEN = ["queued", "running"];

export interface TrainingResultInput {
  bestModel: string;
  params: string;
  metrics: { model: string; aucVal: number; aucTest: number }[];
  /** [cell key, risk 0..1] */
  cells: [string, number][];
}

type RunWithModel = TrainingRun & { model: { isActive: boolean } | null };
const withModel = { model: { select: { isActive: true } } };

function toRun(r: RunWithModel) {
  return {
    id: r.id,
    status: r.status,
    datasetVersion: r.datasetVersion,
    bestModel: r.bestModel,
    params: r.params,
    metrics: r.metrics,
    modelVersion: r.modelVersion,
    isActive: r.model?.isActive ?? false,
    error: r.error,
    createdAt: r.createdAt,
    startedAt: r.startedAt,
    finishedAt: r.finishedAt,
  };
}

async function failStale(): Promise<void> {
  await prisma.trainingRun.updateMany({
    where: { status: { in: OPEN }, createdAt: { lt: new Date(Date.now() - STALE_MS) } },
    data: { status: "failed", error: "No answer from the training job", finishedAt: new Date() },
  });
}

/** Moves an open run to its final state; a second or late answer is refused. */
async function finish(tx: Prisma.TransactionClient, id: string, data: Prisma.TrainingRunUncheckedUpdateManyInput) {
  const { count } = await tx.trainingRun.updateMany({
    where: { id, status: { in: OPEN } },
    data: { ...data, finishedAt: new Date() },
  });
  if (count === 0) throw new HttpError(HTTP_STATUS.CONFLICT.withMessage("Training run is not in progress"));
}

export const trainingRunService = {
  async list() {
    await failStale();
    const items = await prisma.trainingRun.findMany({
      orderBy: { createdAt: "desc" },
      take: 10,
      include: withModel,
    });
    return { configured: isTrainingConfigured(), items: items.map(toRun) };
  },

  async start(requestedBy: string) {
    if (!isTrainingConfigured()) {
      throw new HttpError(HTTP_STATUS.SERVICE_UNAVAILABLE.withMessage("Training is not set up on the server"));
    }
    const dataset = await prisma.trainingDataset.findFirst({ where: { isActive: true } });
    if (!dataset) throw new HttpError(HTTP_STATUS.NOT_FOUND.withMessage("No active training dataset"));
    const source = await prisma.riskModelRun.findFirst({ where: { isActive: true } });

    await failStale();
    let run: RunWithModel;
    try {
      run = await prisma.trainingRun.create({
        data: { datasetVersion: dataset.version, sourceVersion: source?.version, requestedBy },
        include: withModel,
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new HttpError(HTTP_STATUS.CONFLICT.withMessage("A training run is already in progress"));
      }
      throw error;
    }

    try {
      await dispatchTraining(run.id);
    } catch (error) {
      console.error("[training-run] dispatch failed:", error);
      await finish(prisma, run.id, { status: "failed", error: "Could not start the training job" });
      throw new HttpError(HTTP_STATUS.BAD_GATEWAY.withMessage("Could not start the training job"));
    }
    return toRun(run);
  },

  /** What the job learns from and the cells it scores. */
  async getData(id: string) {
    const { count } = await prisma.trainingRun.updateMany({
      where: { id, status: "queued" },
      data: { status: "running", startedAt: new Date() },
    });
    if (count === 0) throw new HttpError(HTTP_STATUS.CONFLICT.withMessage("Training run is not queued"));
    const run = await prisma.trainingRun.findUniqueOrThrow({ where: { id } });

    const [samples, cells] = await Promise.all([
      prisma.trainingSample.findMany({
        where: { version: run.datasetVersion },
        orderBy: [{ pointId: "asc" }, { label: "asc" }],
      }),
      prisma.riskCell.findMany({
        where: { version: run.sourceVersion ?? "" },
        orderBy: { cellKey: "asc" },
        select: { cellKey: true, features: true },
      }),
    ]);
    const featureNames = Object.keys((samples[0]?.features ?? {}) as object).sort();
    const values = (features: unknown) => featureNames.map((f) => (features as Record<string, number> | null)?.[f]);
    return {
      featureNames,
      samples: samples.map((s) => ({ label: s.label, block: s.block10k, values: values(s.features) })),
      cells: cells.map((c) => [c.cellKey, values(c.features)]),
    };
  },

  /** Stores the scores as a new inactive version, all cells or none. */
  async complete(id: string, result: TrainingResultInput) {
    await prisma.$transaction(
      async (tx) => {
        const run = await tx.trainingRun.findUnique({ where: { id }, include: { source: true } });
        if (!run) throw new HttpError(HTTP_STATUS.NOT_FOUND.withMessage("Training run not found"));
        if (!OPEN.includes(run.status)) {
          throw new HttpError(HTTP_STATUS.CONFLICT.withMessage("Training run is not in progress"));
        }

        let modelVersion: string | null = null;
        if (run.source) {
          modelVersion = `train-${id.replace(/-/g, "")}`; // fits VARCHAR(40)
          const { gridSizeM, cellCount } = run.source;
          await tx.riskModelRun.create({ data: { version: modelVersion, gridSizeM, cellCount } });
          const inserted = await tx.$executeRaw(Prisma.sql`
            INSERT INTO "risk_cells" ("version", "cell_key", "center_lat", "center_lng", "risk", "features")
            SELECT ${modelVersion}, c."cell_key", c."center_lat", c."center_lng", t.risk, c."features"
            FROM unnest(${result.cells.map(([key]) => key)}::text[], ${result.cells.map(([, risk]) => risk)}::float8[])
                 AS t(cell_key, risk)
            JOIN "risk_cells" c ON c."version" = ${run.source.version} AND c."cell_key" = t.cell_key`);
          if (inserted !== cellCount) {
            throw new HttpError(
              HTTP_STATUS.BAD_REQUEST.withMessage(`Expected scores for ${cellCount} cells, got ${inserted}`),
            );
          }
        }
        await finish(tx, id, {
          status: "succeeded",
          bestModel: result.bestModel,
          params: result.params,
          metrics: result.metrics,
          modelVersion,
        });
      },
      { timeout: 60_000 },
    );
  },

  async fail(id: string, error: string) {
    await finish(prisma, id, { status: "failed", error });
  },

  /** Makes the run's scores the ones the map shows. */
  async activate(id: string) {
    const run = await prisma.trainingRun.findUnique({ where: { id } });
    if (!run?.modelVersion) throw new HttpError(HTTP_STATUS.NOT_FOUND.withMessage("This run has no map scores"));
    await prisma.$transaction([
      prisma.riskModelRun.updateMany({ where: { isActive: true }, data: { isActive: false } }),
      prisma.riskModelRun.update({ where: { version: run.modelVersion }, data: { isActive: true } }),
    ]);
    return toRun(await prisma.trainingRun.findUniqueOrThrow({ where: { id }, include: withModel }));
  },
};
