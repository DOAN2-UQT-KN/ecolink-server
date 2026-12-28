/** Training data of the risk model: import integrity rules and the admin summary, on a real Postgres. */
import { randomUUID } from "node:crypto";
import { prisma } from "./setup/test-db";
import { trainingDataAdminService } from "../modules/training_data/training-data-admin.service";

const V = `it-${randomUUID().slice(0, 8)}`;
const point = (pointId: number, province: string) => ({
  version: V, pointId, province, source: "it", siteType: "dump", lat: 10.8, lng: 106.7,
  geocodeStatus: "ok", needsReview: false,
});
const sample = (pointId: number, label: number) => ({
  version: V, pointId, label, lat: 10.8, lng: 106.7, split: "train", block10k: "1_1", features: {},
});
const result = (model: string, background: string, seed: number, aucTest: number) => ({
  version: V, model, background, seed, params: "", aucVal: 0.5, aucTest,
});

afterAll(async () => {
  await prisma.trainingDataset.deleteMany({ where: { version: V } });
  await prisma.$disconnect();
});

test("without an active dataset the summary is a 404", async () => {
  await expect(trainingDataAdminService.getActive()).rejects.toThrow("No active training dataset");
});

test("the summary counts rows and averages each model over its splits", async () => {
  await prisma.trainingDataset.create({
    data: { version: V, collectedAt: new Date("2026-12-01"), stats: { queries: 5 }, isActive: true },
  });
  await prisma.trainingPoint.createMany({ data: [point(1, "Hà Nội"), point(2, "Hà Nội"), point(3, "Huế")] });
  await prisma.trainingSample.createMany({ data: [sample(1, 1), sample(1, 0), sample(2, 1)] });
  await prisma.trainingResult.createMany({
    data: [result("svm", "matched", 0, 0.5), result("svm", "matched", 1, 0.6), result("svm", "random", 0, 0.7)],
  });

  const summary = await trainingDataAdminService.getActive();
  expect(summary).toMatchObject({
    version: V, collectedAt: "2026-12-01", stats: { queries: 5 },
    provinces: 2, points: 3, dumpSamples: 2, backgroundSamples: 1,
  });
  expect(summary.models).toEqual([
    { model: "svm", background: "random", aucTest: 0.7 },
    { model: "svm", background: "matched", aucTest: expect.closeTo(0.55) },
  ]);
});

test("a sample must belong to a collected point, and only one dataset can be active", async () => {
  await expect(prisma.trainingSample.create({ data: sample(99, 1) })).rejects.toThrow();
  await expect(
    prisma.trainingDataset.create({
      data: { version: `${V}-2`, collectedAt: new Date(), stats: {}, isActive: true },
    }),
  ).rejects.toThrow();
});
