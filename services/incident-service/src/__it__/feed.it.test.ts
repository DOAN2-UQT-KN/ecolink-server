/**
 * Bảng tin (specs/019, quickstart IT1–IT10) against a real Postgres: order of the tiers, one post per
 * report or campaign, a fixed number of queries per page, privacy of the payloads, and that the
 * actions the feed triggers are still refused by the server for whoever may not do them.
 *
 * identity, reward and notification clients are mocked; the DB is real.
 */
process.env.JWT_SECRET = process.env.JWT_SECRET || "it-feed-secret";
process.env.PRISMA_QUERY_EVENTS = "1";

import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { Prisma } from "@prisma/client";
import express from "express";
import jwt from "jsonwebtoken";
import { prisma } from "./setup/test-db";

jest.mock("../modules/organization/identity-user.client", () => ({
  fetchOrganizationOwnersByUserIds: async (ids: string[]) =>
    new Map(ids.map((id) => [id.toLowerCase(), { id, name: `Name ${id.slice(0, 4)}`, avatar: null, bio: null }])),
  getUserProfile: (m: Map<string, unknown>, id: string) => m.get(id.toLowerCase()),
  fetchUserIdsNearPoint: async () => [],
  fetchUserVoteProfile: async () => ({
    createdAt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
    emailVerified: true,
    savedLocationDistanceM: null,
    phoneNumber: "0901234567",
  }),
}));
jest.mock("../modules/reward/reward-service.client", () => ({
  rewardServiceClient: { getCampaignCompletionPoints: async () => 20, getEarnings: async () => [] },
}));
jest.mock("../queue/register", () => ({
  backgroundJobDispatcher: {
    dispatch: jest.fn().mockResolvedValue(undefined),
    enqueue: jest.fn().mockResolvedValue(undefined),
  },
}));
jest.mock("../modules/campaign/nearby-users", () => ({ findNearbyUserIds: jest.fn().mockResolvedValue([]) }));
jest.mock("../modules/campaign/notification-jobs.client", () => ({
  enqueueWebsiteNotificationsToUsers: jest.fn().mockResolvedValue(undefined),
  enqueueWebsiteNotification: jest.fn().mockResolvedValue(undefined),
}));

import { CampaignStatus } from "@da2/constants";
import { ReportStatus } from "../constants/status.enum";
import { camelCaseRequestBody, snakeCaseResponseBody } from "../middleware/case-transform.middleware";
import campaignRoutes from "../modules/campaign/campaign.routes";
import feedRoutes from "../modules/feed/feed.routes";

const HOUR = 60 * 60 * 1000;
const O = { lat: 10.7769, lng: 106.7009 };
/** About `km` north of O. */
const north = (km: number) => ({ latitude: O.lat + km / 111.2, longitude: O.lng });

const U = randomUUID(); // a resident near O
const M = randomUUID(); // member of the organization running the campaigns
const V = randomUUID(); // someone else with a report still being checked
const SOS_PHONE = "0909000111";

let server: ReturnType<express.Application["listen"]>;
let base: string;
let queries = 0;

const token = (userId: string) => jwt.sign({ userId, email: `${userId}@x.dev`, role: "user" }, process.env.JWT_SECRET!);

async function call(method: string, path: string, userId: string, body?: unknown) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { authorization: `Bearer ${token(userId)}`, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: (await res.json()) as Record<string, any> };
}

async function feed(userId: string, query = `lat=${O.lat}&lng=${O.lng}`) {
  const before = queries;
  const res = await call("GET", `/feed?${query}`, userId);
  return { ...res, queries: queries - before, items: (res.body.data?.items ?? []) as Array<Record<string, any>> };
}

async function seed() {
  const now = new Date();
  const org = await prisma.organization.create({
    data: {
      name: `Org ${randomUUID()}`,
      slug: `org-${randomUUID()}`,
      logoUrl: "https://example.com/logo.png",
      status: 1,
      members: { create: [{ userId: M, role: "OWNER", source: "INTERNAL" }] },
    },
  });
  const campaign = (title: string, status: number, km: number, extra: Partial<Prisma.CampaignUncheckedCreateInput> = {}) =>
    prisma.campaign.create({
      data: {
        title,
        status,
        organizationId: org.id,
        createdBy: M,
        approvedAt: new Date(now.getTime() - 24 * HOUR),
        ...north(km),
        meetingPoints: { create: [{ ...north(km), radiusKm: 1 }] },
        ...extra,
      },
      include: { meetingPoints: true },
    });
  const report = (title: string, km: number, status: number, userId: string | null = randomUUID()) =>
    prisma.report.create({ data: { title, userId, ...north(km), status, isVerify: status === ReportStatus._STATUS_TODO } });

  const d1 = await report("D1 near", 2, ReportStatus._STATUS_TODO);
  const d2 = await report("D2 far", 20, ReportStatus._STATUS_TODO);
  const pending = await report("V pending", 1, ReportStatus._STATUS_PENDING, V);

  // D3: upcoming, shift A short and starting in 48 h, shift C turned off.
  const d3 = await campaign("D3 upcoming", CampaignStatus.UPCOMING, 3);
  const start = new Date(now.getTime() + 48 * HOUR);
  const day = await prisma.campaignDay.create({ data: { campaignId: d3.id, startAt: start, endAt: new Date(start.getTime() + 4 * HOUR) } });
  const mp2 = await prisma.campaignMeetingPoint.create({ data: { campaignId: d3.id, ...north(3.1), radiusKm: 1, sortOrder: 1 } });
  const shiftA = await prisma.campaignShift.create({
    data: { campaignId: d3.id, dayId: day.id, meetingPointId: d3.meetingPoints[0].id, startAt: start, endAt: new Date(start.getTime() + 4 * HOUR), minVolunteers: 5 },
  });
  const shiftC = await prisma.campaignShift.create({
    data: { campaignId: d3.id, dayId: day.id, meetingPointId: mp2.id, startAt: start, endAt: new Date(start.getTime() + 4 * HOUR), minVolunteers: 0 },
  });

  // D4: completed 5 days ago.
  const d4 = await campaign("D4 done", CampaignStatus.COMPLETED, 4);
  await prisma.campaignStatusLog.create({
    data: { campaignId: d4.id, type: "STATUS_CHANGE", event: "complete", toStatus: CampaignStatus.COMPLETED, actorRole: "system", createdAt: new Date(now.getTime() - 5 * 24 * HOUR) },
  });

  // D5: waiting for completion, two meeting points voting (20 h and 60 h left).
  const d5 = await campaign("D5 voting", CampaignStatus.PENDING_COMPLETION, 1);
  const mpB = await prisma.campaignMeetingPoint.create({ data: { campaignId: d5.id, ...north(1.2), radiusKm: 1, sortOrder: 1 } });
  const cleaned = await report("D5 trash", 1, ReportStatus._STATUS_INPROCESS);
  const layer1 = [{ reportId: cleaned.id, level: "pass", issues: [], beforeUrls: ["https://x/b.jpg"], afterUrls: ["https://x/a.jpg"] }];
  const round = (meetingPointId: string, hoursLeft: number) =>
    prisma.meetingPointVerification.create({
      data: {
        campaignId: d5.id,
        meetingPointId,
        round: 1,
        status: "voting",
        reportIds: [cleaned.id],
        layer1Level: "pass",
        layer1: layer1 as unknown as Prisma.InputJsonValue,
        score: 7,
        windowEndsAt: new Date(now.getTime() + hoursLeft * HOUR),
      },
    });
  const v20 = await round(d5.meetingPoints[0].id, 20);
  const v60 = await round(mpB.id, 60);
  await prisma.meetingPointVote.create({
    data: { verificationId: v60.id, userId: randomUUID(), value: 1, weight: 3, weightReason: "on_site" },
  });

  // D6: a manpower SOS 800 m away, raised by someone not on the team.
  const sos = await prisma.sos.create({
    data: { campaignId: d5.id, type: "manpower", state: "open", phone: SOS_PHONE, address: "x", ...north(0.8), createdBy: randomUUID(), reporterRole: "volunteer" },
  });

  return { d1, d2, pending, d3, d4, d5, v20, v60, sos, shiftA, shiftC, cleaned };
}

let s: Awaited<ReturnType<typeof seed>>;

beforeAll(async () => {
  (prisma as unknown as { $on: (e: "query", cb: () => void) => void }).$on("query", () => {
    queries += 1;
  });
  const app = express();
  app.use(express.json());
  app.use(camelCaseRequestBody);
  app.use(snakeCaseResponseBody);
  app.use("/api/v1/feed", feedRoutes);
  app.use("/api/v1/campaigns", campaignRoutes);
  server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});

afterAll(async () => {
  await new Promise((r) => server.close(r));
  await prisma.$disconnect();
});

beforeEach(async () => {
  await prisma.$executeRaw(
    Prisma.sql`TRUNCATE TABLE "organizations", "campaigns", "reports", "sos", "outbox_events" RESTART IDENTITY CASCADE`,
  );
  s = await seed();
});

describe("GET /feed", () => {
  it("IT1: ranks by tier and shows each report or campaign once", async () => {
    const { status, items } = await feed(U);
    expect(status).toBe(200);
    expect(items.map((i) => `${i.type}:${i.rank_reason}`)).toEqual([
      "sos:1:sos_3km",
      "vote:3:vote_lt24h",
      "campaign:4:campaign_short_72h",
      "vote:5:vote",
      "done:6:recent",
      "report:6:recent",
    ]);
    expect(items.find((i) => i.type === "report").entity_id).toBe(s.d1.id);
    const shifts = items.find((i) => i.type === "campaign").payload.shifts;
    expect(shifts.map((x: { id: string }) => x.id)).toEqual([s.shiftA.id]);
    expect(shifts[0]).toMatchObject({ short_by: 5, registered_by_me: false });
    const ids = items.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("IT2: the number of queries does not grow with the page size", async () => {
    const small = await feed(U, `lat=${O.lat}&lng=${O.lng}&limit=2`);
    const large = await feed(U, `lat=${O.lat}&lng=${O.lng}&limit=20`);
    // Ten more reports on the page must not add a single query.
    await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        prisma.report.create({ data: { title: `extra ${i}`, userId: randomUUID(), ...north(0.5 + i * 0.1), status: ReportStatus._STATUS_TODO, isVerify: true } }),
      ),
    );
    const larger = await feed(U, `lat=${O.lat}&lng=${O.lng}&limit=20`);
    expect(larger.items.length).toBeGreaterThan(large.items.length);
    expect(larger.queries).toBe(large.queries);
    expect(small.queries).toBeLessThanOrEqual(large.queries);
  });

  it("IT3: a member of the organization cannot vote, here or through the API", async () => {
    const { items } = await feed(M);
    const vote = items.find((i) => i.type === "vote");
    expect(vote.payload).toMatchObject({ can_vote: false, cannot_vote_reason: "org_member" });
    const filtered = await feed(M, `lat=${O.lat}&lng=${O.lng}&filter=vote`);
    expect(filtered.items.map((i) => i.type)).toEqual(["sos"]);
    const res = await call("PUT", `/campaigns/${s.d5.id}/verification/${s.v20.meetingPointId}/vote`, M, { value: "up" });
    expect(res.status).toBe(403);
  });

  it("IT4: 'not clean' without a note or a photo is refused by the API", async () => {
    const res = await call("PUT", `/campaigns/${s.d5.id}/verification/${s.v20.meetingPointId}/vote`, U, {
      value: "down",
      report_ids: [s.cleaned.id],
    });
    expect(res.status).toBe(400);
  });

  it("IT5: the SOS reporter's name and phone never reach someone off the team", async () => {
    const res = await feed(U);
    const sos = res.items.find((i) => i.type === "sos");
    expect(sos.payload.phone).toBeNull();
    expect(sos.payload.reporter).toBeNull();
    expect(JSON.stringify(res.body)).not.toContain(SOS_PHONE);
  });

  it("IT6: a report still being checked shows to its sender only", async () => {
    expect((await feed(U)).items.some((i) => i.entity_id === s.pending.id)).toBe(false);
    const mine = (await feed(V)).items.find((i) => i.entity_id === s.pending.id);
    expect(mine.payload).toMatchObject({ checking: true, step: 1, is_mine: true });
  });

  it("IT7: a report taken by a campaign leaves the feed", async () => {
    await prisma.report.update({ where: { id: s.d1.id }, data: { status: ReportStatus._STATUS_INPROCESS } });
    expect((await feed(U)).items.some((i) => i.entity_id === s.d1.id)).toBe(false);
  });

  it("IT8: vote posts carry no score and no other voter's weight", async () => {
    const vote = (await feed(U)).items.find((i) => i.entity_id === s.v60.id);
    expect(vote.payload).not.toHaveProperty("score");
    expect(vote.payload.votes).toHaveLength(1);
    expect(vote.payload.votes[0]).not.toHaveProperty("weight");
    expect(vote.payload.my_weight_preview).toMatchObject({ weight: 1, reason: "nearby" });
  });

  it("IT10: without a location, newest first and a hint to set one", async () => {
    const res = await feed(U, "");
    expect(res.body.data.meta.needs_location).toBe(true);
    expect(res.items.some((i) => i.type === "sos")).toBe(false);
    expect(res.items.some((i) => i.entity_id === s.d2.id)).toBe(true);
  });

  it("pages with a cursor without repeating a post", async () => {
    const first = await feed(U, `lat=${O.lat}&lng=${O.lng}&limit=3`);
    const cursor = first.body.data.next_cursor as string;
    expect(cursor).toBeTruthy();
    const second = await feed(U, `lat=${O.lat}&lng=${O.lng}&limit=3&cursor=${cursor}`);
    const ids = [...first.items, ...second.items].map((i) => i.id);
    expect(new Set(ids).size).toBe(6);
  });

  it("rejects a bad filter and a lone latitude", async () => {
    expect((await call("GET", "/feed?filter=nope", U)).status).toBe(400);
    expect((await call("GET", `/feed?lat=${O.lat}`, U)).status).toBe(400);
  });
});

describe("IT9: thanks to the cleanup team", () => {
  it("toggles once per user, only on a completed campaign", async () => {
    const put = () => call("PUT", `/campaigns/${s.d4.id}/thanks`, U);
    expect((await put()).body.data).toEqual({ thanks_count: 1, thanked_by_me: true });
    expect((await put()).body.data).toEqual({ thanks_count: 1, thanked_by_me: true });
    expect((await call("DELETE", `/campaigns/${s.d4.id}/thanks`, U)).body.data).toEqual({ thanks_count: 0, thanked_by_me: false });
    const refused = await call("PUT", `/campaigns/${s.d3.id}/thanks`, U);
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe("CAMPAIGN_THANKS_NOT_ALLOWED");
  });

  it("shows in the summary post", async () => {
    await call("PUT", `/campaigns/${s.d4.id}/thanks`, U);
    const done = (await feed(U)).items.find((i) => i.type === "done");
    expect(done.payload).toMatchObject({ thanks_count: 1, thanked_by_me: true });
  });
});
