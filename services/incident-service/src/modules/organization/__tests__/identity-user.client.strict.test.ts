/** Real axios against a local server: what an error carries depends on axios itself. */
import axios from "axios";
import { randomUUID } from "crypto";
import http from "http";
import type { AddressInfo } from "net";
import { inspect } from "util";
import { resetHttpCircuitsForTests } from "../../../resilience/http-circuit";
import {
  fetchActiveUserIdsInPolygonsStrict,
  filterActiveUserIdsForNotificationKindStrict,
  filterUserIdsForNotificationKind,
} from "../identity-user.client";

const KEY = "secret-internal-key";
const KIND = "AREA_VERIFY_INVITE";
const RING: [number, number][] = [[106.7, 10.8], [106.71, 10.8], [106.71, 10.81], [106.7, 10.8]];
const [A, B] = [randomUUID(), randomUUID()];

type Answer = { status?: number; body: unknown } | "hang up" | "never";
let respond: (body: any, n: number) => Answer;
let requests: { url?: string; key: unknown; bytes: number; body: any }[];
let inFlight: number;
let overlapped: boolean;

const server = http.createServer((req, res) => {
  overlapped ||= inFlight++ > 0;
  const chunks: Buffer[] = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const raw = Buffer.concat(chunks);
    const body = JSON.parse(raw.toString());
    requests.push({ url: req.url, key: req.headers["x-internal-api-key"], bytes: raw.length, body });
    const answer = respond(body, requests.length);
    setTimeout(() => {
      inFlight--;
      if (answer === "never") return;
      if (answer === "hang up") return void req.socket.destroy();
      res.writeHead(answer.status ?? 200, { "content-type": "application/json" });
      res.end(JSON.stringify(answer.body));
    }, 5);
  });
});

const ok = (ids: unknown[]): Answer => ({ body: { success: true, data: { user_ids: ids } } });
const inPolygons = () => fetchActiveUserIdsInPolygonsStrict([RING]);
const filter = (userIds: string[] = [A, B]) =>
  filterActiveUserIdsForNotificationKindStrict({ userIds, kind: KIND });

const expectSafe = (value: unknown) => {
  const shown = inspect(value, { depth: 10, showHidden: true });
  for (const secret of [KEY, A, B, "106.7", "10.8"]) expect(shown).not.toContain(secret);
};

beforeAll((done) => void server.listen(0, "127.0.0.1", done));
afterAll((done) => {
  server.closeAllConnections();
  server.close(done);
});

beforeEach(() => {
  resetHttpCircuitsForTests();
  process.env.IDENTITY_SERVICE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.INTERNAL_IDENTITY_API_KEY = KEY;
  requests = [];
  inFlight = 0;
  overlapped = false;
  const create = axios.create.bind(axios);
  jest.spyOn(axios, "create").mockImplementation((config) => create({ ...config, timeout: 200 }));
});
afterEach(() => jest.restoreAllMocks());

describe.each([
  ["fetchActiveUserIdsInPolygonsStrict", inPolygons],
  ["filterActiveUserIdsForNotificationKindStrict", filter],
] as [string, () => Promise<string[]>][])("%s", (_name, run) => {
  it.each(["user_ids", "userIds"])("reads data.%s", async (field) => {
    respond = () => ({ body: { success: true, data: { [field]: [A] } } });
    expect(await run()).toEqual([A]);
    expect(requests[0].key).toBe(KEY);
  });

  it("takes an empty array as a valid answer", async () => {
    respond = () => ok([]);
    expect(await run()).toEqual([]);
  });

  it.each<[string, Answer]>([
    ["500", { status: 500, body: { success: false } }],
    ["400 echoing the request", { status: 400, body: { errors: [{ value: [A, RING] }] } }],
    ["a dropped connection", "hang up"],
    ["a timeout", "never"],
    ["200 with success false", { body: { success: false, data: { user_ids: [A] } } }],
    ["no data", { body: { success: true } }],
    ["neither field", { body: { success: true, data: { users: [A] } } }],
    ["a field that is not an array", { body: { success: true, data: { user_ids: A } } }],
    ["an entry that is not a string", ok([A, null])],
    ["a body that is not an object", { body: "ok" }],
  ])("throws an error without request data on %s", async (_case, answer) => {
    respond = () => answer;
    const error = await run().then(
      () => undefined,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(Error);
    expectSafe(error);
  });

  it("throws when identity is not configured", async () => {
    delete process.env.INTERNAL_IDENTITY_API_KEY;
    await expect(run()).rejects.toThrow("must be configured");
  });

  it("throws without a request while the circuit is open", async () => {
    respond = () => ({ status: 500, body: {} });
    for (let i = 0; i < 5; i++) await run().catch(() => {});
    const before = requests.length;
    await expect(run()).rejects.toThrow("Circuit breaker open");
    expect(requests).toHaveLength(before);
  });
});

describe("requests", () => {
  it("sends the polygons as given", async () => {
    respond = () => ok([]);
    await inPolygons();
    expect(requests).toMatchObject([
      { url: "/internal/v1/users/ids-in-polygons", body: { polygons: [RING] } },
    ]);
  });

  it("filters active accounts 500 at a time, one batch after another, under 100 KB", async () => {
    const ids = Array.from({ length: 1001 }, () => randomUUID());
    respond = (body) => ok(body.userIds);
    expect(await filter([...ids, ids[0]])).toEqual(ids);
    expect(requests.map((r) => r.body.userIds.length)).toEqual([500, 500, 1]);
    expect(requests.every((r) => r.body.activeOnly === true && r.body.kind === KIND)).toBe(true);
    expect(Math.max(...requests.map((r) => r.bytes))).toBeLessThan(100_000);
    expect(overlapped).toBe(false);
  });

  it("fails as a whole on one failed batch, and asks no further", async () => {
    respond = (body, n) => (n === 2 ? { status: 500, body: {} } : ok(body.userIds));
    await expect(filter(Array.from({ length: 1500 }, () => randomUUID()))).rejects.toThrow("500");
    expect(requests).toHaveLength(2);
  });

  it("asks nothing for an empty list", async () => {
    expect(await filter([])).toEqual([]);
    expect(requests).toHaveLength(0);
  });
});

describe("filterUserIdsForNotificationKind", () => {
  const lenient = () => filterUserIdsForNotificationKind({ userIds: [A, B], kind: KIND });

  it("stays fail-open and logs only message and status", async () => {
    const spy = jest.spyOn(console, "error").mockImplementation(() => {});
    respond = () => ({ status: 503, body: { ids: [A] } });
    expect(await lenient()).toEqual([A, B]);
    expect(spy.mock.calls).toEqual([
      [expect.any(String), "Request failed with status code 503", 503],
    ]);
    expectSafe(spy.mock.calls);
  });

  it("does not send activeOnly, and still reads a malformed body as nobody", async () => {
    respond = () => ({ body: { success: true } });
    expect(await lenient()).toEqual([]);
    expect(requests[0].body).toEqual({ userIds: [A, B], kind: KIND });
  });
});
