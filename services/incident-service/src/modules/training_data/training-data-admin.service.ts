import prisma from "../../config/prisma.client";
import { HttpError, HTTP_STATUS } from "../../constants/http-status";

export const trainingDataAdminService = {
  /** The active dataset in numbers: collection steps, stored rows and the mean score of each model. */
  async getActive() {
    const dataset = await prisma.trainingDataset.findFirst({ where: { isActive: true } });
    if (!dataset) throw new HttpError(HTTP_STATUS.NOT_FOUND.withMessage("No active training dataset"));

    const where = { version: dataset.version };
    const [provinces, points, labels, models] = await Promise.all([
      prisma.trainingPoint.groupBy({ by: ["province"], where }),
      prisma.trainingPoint.count({ where }),
      prisma.trainingSample.groupBy({ by: ["label"], where, _count: true }),
      prisma.trainingResult.groupBy({
        by: ["model", "background"],
        where,
        _avg: { aucTest: true },
        orderBy: { _avg: { aucTest: "desc" } },
      }),
    ]);
    const samplesWith = (label: number) => labels.find((l) => l.label === label)?._count ?? 0;

    return {
      version: dataset.version,
      collectedAt: dataset.collectedAt.toISOString().slice(0, 10),
      stats: dataset.stats,
      provinces: provinces.length,
      points,
      dumpSamples: samplesWith(1),
      backgroundSamples: samplesWith(0),
      models: models.map((m) => ({ model: m.model, background: m.background, aucTest: m._avg.aucTest })),
    };
  },
};
