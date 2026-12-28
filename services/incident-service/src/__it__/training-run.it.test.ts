/**
 * Admin "Train" button on a real Postgres, over HTTP: who may call what, one run at a time, the data
 * handed to the job, its result stored as an inactive map version, and switching the map to it.
 * AWS itself is stubbed.
 */
import { createHmac, randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import express from "express";
import jwt from "jsonwebtoken";
import { ECSClient } from "@aws-sdk/client-ecs";
import { Prisma } from "@prisma/client";
import { prisma } from "./setup/test-db";
import { camelCaseRequestBody, snakeCaseResponseBody } from "../middleware/case-transform.middleware";
import { adminTrainingRunRouter, trainingJobRouter } from "../modules/training_run/training-run.routes";

const tag = randomUUID().slice(0, 8);
const DATASET = `it-ds-${tag}`;
const MAP = `it-map-${tag}`;
const KEY = "it-training-key";
const ECS_ENV = {
  TRAINING_ECS_CLUSTER: "it-cluster",
  TRAINING_ECS_TASK_DEFINITION: "it-task",
  TRAINING_ECS_SUBNETS: "subnet-1,subnet-2",
  TRAINING_ECS_SECURITY_GROUP: "sg-1",
  TRAINING_API_KEY: KEY,
};
const jobKey = (runId: string) => createHmac("sha256", KEY).update(runId).digest("hex");
let ecs: jest.SpyInstance;
let server: Server;
let base: string;

const token = (role: string) =>
  jwt.sign({ userId: randomUUID(), email: "it@example.test", role }, process.env.JWT_SECRET!);

async function call(method: string, path: string, headers: Record<string, string>, payload?: unknown) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { status: res.status, body: (await res.json()) as any };
}
const admin = (method: string, path = "", role = "ADMIN") =>
  call(method, `/admin/training-runs${path}`, { Authorization: `Bearer ${token(role)}` });
const job = (method: string, path: string, payload?: unknown, key = jobKey(path.split("/")[0])) =>
  call(method, `/training-runs/${path}`, { "x-training-api-key": key }, payload);

let cellKeys: string[];
const result = (cells: [string, number][]) => ({
  best_model: "xgboost",
  params: "depth=2",
  metrics: [{ model: "xgboost", auc_val: 0.58, auc_test: 0.57 }],
  cells,
});

beforeAll(async () => {
  Object.assign(process.env, ECS_ENV);
  await prisma.riskModelRun.updateMany({ data: { isActive: false } });
  await prisma.trainingDataset.updateMany({ data: { isActive: false } });
  await prisma.trainingDataset.create({
    data: { version: DATASET, collectedAt: new Date("2026-12-01"), stats: {}, isActive: true },
  });
  await prisma.trainingPoint.create({
    data: {
      version: DATASET, pointId: 1, source: "it", province: "Huế", siteType: "dump",
      lat: 16.4, lng: 107.6, geocodeStatus: "ok", needsReview: false,
    },
  });
  await prisma.trainingSample.createMany({
    data: [1, 0].map((label) => ({
      version: DATASET, pointId: 1, label, lat: 16.4, lng: 107.6, split: "train", block10k: "1_1",
      features: { pop_density: 5 + label, dist_canal: 10 },
    })),
  });
  await prisma.riskModelRun.create({ data: { version: MAP, gridSizeM: 250, cellCount: 2, isActive: true } });
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO risk_cells (version, cell_key, center_lat, center_lng, risk, features)
    SELECT ${MAP}, grid_cell_key(lat, 106.7, 250), lat, 106.7, 0.1, '{"dist_canal": 1, "pop_density": 2}'::jsonb
    FROM unnest(ARRAY[10.70, 10.80]::float8[]) AS t(lat)`);
  cellKeys = (await prisma.riskCell.findMany({ where: { version: MAP }, orderBy: { cellKey: "asc" } })).map((c) => c.cellKey);

  const app = express();
  app.use(express.json(), camelCaseRequestBody, snakeCaseResponseBody);
  app.use("/admin/training-runs", adminTrainingRunRouter);
  app.use("/training-runs", trainingJobRouter);
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

beforeEach(() => {
  ecs = jest.spyOn(ECSClient.prototype, "send").mockImplementation(async () => ({ tasks: [{}], failures: [] }));
});

afterAll(async () => {
  server.close();
  await prisma.trainingDataset.delete({ where: { version: DATASET } });
  await prisma.riskModelRun.deleteMany({ where: { OR: [{ version: MAP }, { version: { startsWith: "train-" } }] } });
  await prisma.$disconnect();
});

test("only admins start runs, and only the job key reads the data", async () => {
  expect((await admin("POST", "", "USER")).status).toBe(403);
  expect((await call("POST", "/admin/training-runs", {})).status).toBe(401);
  expect((await job("GET", `${randomUUID()}/data`, undefined, "wrong")).status).toBe(401);
  // Neither the server's own key nor the key of another run opens this one.
  expect((await job("GET", `${randomUUID()}/data`, undefined, KEY)).status).toBe(401);
  expect((await job("GET", `${randomUUID()}/data`, undefined, jobKey(randomUUID()))).status).toBe(401);
  expect(ecs).not.toHaveBeenCalled();
});

test("train, receive the scores, then switch the map", async () => {
  const started = await admin("POST");
  expect(started.status).toBe(201);
  const id = started.body.data.id as string;
  expect(ecs.mock.calls[0][0].input).toMatchObject({
    cluster: "it-cluster",
    taskDefinition: "it-task",
    networkConfiguration: { awsvpcConfiguration: { subnets: ["subnet-1", "subnet-2"], securityGroups: ["sg-1"] } },
    overrides: {
      containerOverrides: [
        { environment: [{ name: "RUN_ID", value: id }, { name: "TRAINING_API_KEY", value: jobKey(id) }] },
      ],
    },
  });
  expect((await admin("POST")).status).toBe(409);

  const data = (await job("GET", `${id}/data`)).body.data;
  expect(data.feature_names).toEqual(["dist_canal", "pop_density"]);
  expect(data.samples).toEqual([
    { label: 0, block: "1_1", values: [10, 5] },
    { label: 1, block: "1_1", values: [10, 6] },
  ]);
  expect(data.cells).toEqual(cellKeys.map((k) => [k, [1, 2]]));
  expect((await admin("GET")).body.data.items[0]).toMatchObject({ id, status: "running" });

  // A missing cell or an impossible score must not leave half a map behind.
  expect((await job("POST", `${id}/result`, result([[cellKeys[0], 0.9]]))).status).toBe(400);
  expect((await job("POST", `${id}/result`, result([[cellKeys[0], 1.9], [cellKeys[1], 0.2]]))).status).not.toBe(200);
  expect(await prisma.riskModelRun.count({ where: { version: { startsWith: "train-" } } })).toBe(0);

  const done = result([[cellKeys[0], 0.9], [cellKeys[1], 0.2]]);
  expect((await job("POST", `${id}/result`, done)).status).toBe(200);
  expect((await job("POST", `${id}/result`, done)).status).toBe(409);
  const listed = (await admin("GET")).body.data;
  expect(listed.configured).toBe(true);
  expect(listed.items[0]).toMatchObject({ status: "succeeded", best_model: "xgboost", is_active: false, metrics: done.metrics });
  expect(await prisma.riskModelRun.findFirst({ where: { isActive: true } })).toMatchObject({ version: MAP });

  expect((await admin("POST", `/${id}/activate`)).body.data.is_active).toBe(true);
  const active = await prisma.riskModelRun.findMany({ where: { isActive: true }, include: { cells: { orderBy: { cellKey: "asc" } } } });
  expect(active).toHaveLength(1);
  expect(active[0].cells.map((c) => c.risk)).toEqual([0.9, 0.2]);
});

test("a failed job, a failed start and a silent job all free the button", async () => {
  const first = (await admin("POST")).body.data.id as string;
  expect((await job("POST", `${first}/failure`, { error: "boom" })).status).toBe(200);
  expect((await admin("GET")).body.data.items[0]).toMatchObject({ status: "failed", error: "boom" });

  ecs.mockResolvedValueOnce({ tasks: [], failures: [{ reason: "RESOURCE:CPU" }] });
  const log = jest.spyOn(console, "error").mockImplementation(() => undefined);
  expect((await admin("POST")).status).toBe(502);
  log.mockRestore();

  const silent = (await admin("POST")).body.data.id as string;
  await prisma.trainingRun.update({ where: { id: silent }, data: { createdAt: new Date(Date.now() - 31 * 60_000) } });
  expect((await admin("POST")).status).toBe(201);
  expect(await prisma.trainingRun.findUnique({ where: { id: silent } })).toMatchObject({ status: "failed" });
});

test("without the AWS settings the button is off", async () => {
  delete process.env.TRAINING_ECS_CLUSTER;
  expect((await admin("GET")).body.data.configured).toBe(false);
  expect((await admin("POST")).status).toBe(503);
});
