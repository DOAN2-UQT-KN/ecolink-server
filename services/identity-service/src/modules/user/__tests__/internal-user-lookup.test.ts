/**
 * The internal user lookups over HTTP, on a throwaway Postgres (needs Docker): the spatial
 * condition and the account filters only mean something on a real database.
 */
import { execFileSync } from "child_process";
import { randomUUID } from "crypto";
import express from "express";
import type { Server } from "http";
import type { AddressInfo } from "net";
import path from "path";
import { inspect } from "util";
import type { PrismaClient } from "@prisma/client";

const SERVICE_DIR = path.resolve(__dirname, "../../../..");
const CONTAINER = `identity-lookup-test-${process.pid}`;
const API_KEY = "test-internal-key";
const POLYGONS = "/users/ids-in-polygons";
const FILTER = "/users/notification-prefs/filter";
const KIND = "AREA_VERIFY_INVITE";

type Ring = [number, number][];

/** L shape: the square 106.70..106.72 x 10.80..10.82 without its north-east quarter. */
const L_RING: Ring = [
  [106.7, 10.8], [106.72, 10.8], [106.72, 10.81], [106.71, 10.81],
  [106.71, 10.82], [106.7, 10.82], [106.7, 10.8],
];
const FAR_RING: Ring = [[106.8, 10.9], [106.81, 10.9], [106.81, 10.91], [106.8, 10.9]];
const TRIANGLE: Ring = [[106.7, 10.8], [106.71, 10.8], [106.71, 10.81], [106.7, 10.8]];

function ringOf(points: number): Ring {
  const ring: Ring = Array.from({ length: points - 1 }, (_, i) => {
    const a = (2 * Math.PI * i) / (points - 1);
    // 6 decimals keep 3,000 points under the 100 KB body limit of express.json().
    return [+(106.7 + 0.01 * Math.cos(a)).toFixed(6), +(10.8 + 0.01 * Math.sin(a)).toFixed(6)];
  });
  return [...ring, ring[0]];
}

let prisma: PrismaClient;
let server: Server;
let base: string;

const ids = {
  inside: randomUUID(),
  insideFar: randomUUID(),
  inNotch: randomUUID(),
  outside: randomUUID(),
  noLocation: randomUUID(),
  optedOut: randomUUID(),
  deleted: randomUUID(),
  inactive: randomUUID(),
  pending: randomUUID(),
  unknown: randomUUID(),
};

const docker = (...args: string[]) =>
  execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });

beforeAll(async () => {
  docker(
    "run", "-d", "--rm", "--name", CONTAINER,
    "-e", "POSTGRES_PASSWORD=test", "-p", "127.0.0.1::5432", "postgres:16-alpine",
  );
  // -h 127.0.0.1: the temporary server of the image's init phase listens on the socket only.
  for (let i = 0; ; i++) {
    try {
      docker("exec", CONTAINER, "psql", "-h", "127.0.0.1", "-U", "postgres", "-c", "select 1");
      break;
    } catch (e) {
      if (i > 100) throw e;
      await new Promise((r) => setTimeout(r, 300));
    }
  }
  const address = docker("port", CONTAINER, "5432/tcp").split("\n")[0].trim();
  // Set before Prisma or dotenv load, so the local development database is never used.
  process.env.DATABASE_URL = `postgresql://postgres:test@${address}/postgres`;
  process.env.INTERNAL_IDENTITY_API_KEY = API_KEY;
  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    cwd: SERVICE_DIR,
    env: process.env,
    stdio: "ignore",
  });

  prisma = (await import("../../../config/prisma.client")).default;
  const { caseTransformMiddleware } = await import("../../../middleware/case-transform.middleware");
  const internalRoutes = (await import("../../../internal/internal.routes")).default;

  const role = await prisma.role.findFirstOrThrow();
  const inL = { latitude: 10.805, longitude: 106.705 };
  const user = (id: string, extra: object) => ({
    id, email: `${id}@test.local`, name: "Test", roleId: role.id, ...extra,
  });
  await prisma.user.createMany({
    data: [
      user(ids.inside, inL),
      user(ids.insideFar, { latitude: 10.902, longitude: 106.808 }),
      user(ids.inNotch, { latitude: 10.815, longitude: 106.715 }),
      user(ids.outside, { latitude: 10.7, longitude: 106.6 }),
      user(ids.noLocation, {}),
      user(ids.optedOut, { notificationPreferences: { campaignNearbyVerify: false } }),
      user(ids.deleted, { ...inL, deletedAt: new Date() }),
      user(ids.inactive, { ...inL, status: 2 }),
      user(ids.pending, { ...inL, status: 3 }),
    ],
  });

  // Same order as src/index.ts, which cannot be imported because it listens on import.
  const app = express();
  app.use(express.json());
  app.use(caseTransformMiddleware);
  app.use("/internal/v1", internalRoutes);
  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => resolve());
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/internal/v1`;
}, 120_000);

afterAll(async () => {
  server?.close();
  await prisma?.$disconnect();
  docker("rm", "-f", CONTAINER);
});

afterEach(() => jest.restoreAllMocks());

async function post(url: string, body: unknown, key = API_KEY) {
  const res = await fetch(base + url, {
    method: "POST",
    headers: { "content-type": "application/json", "x-internal-api-key": key },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let json: any;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined; // Express's HTML 404 page
  }
  return { status: res.status, text, json };
}

/** Runs `request` while the users table is missing, and returns what was logged. */
async function withBrokenDatabase(request: () => Promise<void>): Promise<string> {
  const spy = jest.spyOn(console, "error").mockImplementation(() => {});
  await prisma.$executeRawUnsafe("ALTER TABLE users RENAME TO users_gone");
  try {
    await request();
  } finally {
    await prisma.$executeRawUnsafe("ALTER TABLE users_gone RENAME TO users");
  }
  expect(spy).toHaveBeenCalled();
  const args = spy.mock.calls.flat();
  expect(args.some((a) => a instanceof Error)).toBe(false);
  const logged = args.map((a) => inspect(a, { depth: 5 })).join(" ");
  expect(logged).not.toMatch(/\\n\s+at |\n\s+at /); // no stack trace
  return logged;
}

describe("POST /users/ids-in-polygons", () => {
  async function lookup(polygons: unknown) {
    const res = await post(POLYGONS, { polygons });
    expect(res.status).toBe(200);
    expect(Object.keys(res.json.data)).toEqual(["user_ids"]);
    expect(res.text).not.toMatch(/latitude|longitude|106\.|10\.8|10\.9/);
    return (res.json.data.user_ids as string[]).slice().sort();
  }

  it("returns ids of active accounts inside the ring itself, not its bounding box", async () => {
    expect(await lookup([L_RING])).toEqual([ids.inside]);
  });

  it("matches any of several polygons and lists each user once", async () => {
    expect(await lookup([L_RING, FAR_RING, L_RING])).toEqual([ids.inside, ids.insideFar].sort());
  });

  it("answers an empty user_ids array when nobody is inside", async () => {
    expect(await lookup([[[1, 1], [2, 1], [2, 2], [1, 1]]])).toEqual([]);
  });

  it.each([
    ["1 polygon of 4 points", [TRIANGLE]],
    ["20 polygons", Array(20).fill(TRIANGLE)],
    ["3,000 points", [ringOf(3000)]],
  ])("accepts %s", async (_name, polygons) => {
    await lookup(polygons);
  });

  const withPoint = (point: unknown) => [[TRIANGLE[0], point, TRIANGLE[2], TRIANGLE[3]]];

  it.each([
    ["no polygons field", undefined],
    ["polygons that are not an array", "x"],
    ["0 polygons", []],
    ["21 polygons", Array(21).fill(TRIANGLE)],
    ["a polygon that is not an array", [null]],
    ["3 points", [TRIANGLE.slice(0, 3)]],
    ["3,001 points", [ringOf(3001)]],
    ["a point that is not a pair", withPoint([106.71])],
    ["a point with a third value", withPoint([106.71, 10.8, 1])],
    ["longitude above 180", withPoint([180.1, 10.8])],
    ["longitude below -180", withPoint([-180.1, 10.8])],
    ["latitude above 90", withPoint([106.71, 90.1])],
    ["latitude below -90", withPoint([106.71, -90.1])],
    ["a numeric string", withPoint(["106.71", 10.8])],
    ["a null coordinate", withPoint([null, 10.8])],
    ["SQL in a coordinate", withPoint(["1),(1'; drop table users; --", 10.8])],
  ])("rejects %s with 400", async (_name, polygons) => {
    const res = await post(POLYGONS, { polygons });
    expect(res.status).toBe(400);
    expect(res.json.success).toBe(false);
  });

  it("rejects a number that overflows to Infinity", async () => {
    const res = await post(POLYGONS, '{"polygons":[[[1,1],[1e999,1],[2,2],[1,1]]]}');
    expect(res.status).toBe(400);
  });

  it("requires the internal API key", async () => {
    expect((await post(POLYGONS, { polygons: [TRIANGLE] }, "wrong")).status).toBe(401);
  });

  it("answers an error status, not an empty list, and logs no coordinates", async () => {
    const logged = await withBrokenDatabase(async () => {
      const res = await post(POLYGONS, { polygons: [L_RING] });
      expect(res.status).toBe(500);
      expect(res.json.success).toBe(false);
      expect(res.json.data?.user_ids).toBeUndefined();
      expect(res.text).not.toMatch(/106\.7|10\.8/);
    });
    expect(logged).not.toMatch(/106\.7|10\.8/);
  });
});

describe("POST /users/notification-prefs/filter", () => {
  const asked = () => [
    ids.inside, ids.optedOut, ids.deleted, ids.inactive,
    ids.pending, ids.unknown, ids.noLocation,
  ];

  it.each([
    ["without activeOnly", {}],
    ["with activeOnly false", { activeOnly: false }],
  ])("keeps every id that has not opted out %s", async (_name, extra) => {
    const res = await post(FILTER, { kind: KIND, userIds: asked(), ...extra });
    expect(res.status).toBe(200);
    expect(res.json.data).toEqual({
      user_ids: asked().filter((id) => id !== ids.optedOut),
    });
  });

  it("drops unknown, deleted and non-active accounts with activeOnly", async () => {
    const res = await post(FILTER, { kind: KIND, userIds: asked(), activeOnly: true });
    expect(res.status).toBe(200);
    expect(res.json.data).toEqual({ user_ids: [ids.inside, ids.noLocation] });
  });

  it("answers an empty user_ids array when activeOnly leaves nobody", async () => {
    const res = await post(FILTER, { kind: KIND, userIds: [ids.unknown], activeOnly: true });
    expect(res.status).toBe(200);
    expect(res.json.data).toEqual({ user_ids: [] });
  });

  it("still takes at most 500 ids", async () => {
    const res = await post(FILTER, {
      kind: KIND, userIds: Array(501).fill(ids.inside), activeOnly: true,
    });
    expect(res.status).toBe(400);
  });

  it("answers an error status, not an empty list, and logs no user ids", async () => {
    const logged = await withBrokenDatabase(async () => {
      const res = await post(FILTER, { kind: KIND, userIds: [ids.inside], activeOnly: true });
      expect(res.status).toBe(500);
      expect(res.json.data?.user_ids).toBeUndefined();
    });
    expect(logged).not.toContain(ids.inside);
  });
});
