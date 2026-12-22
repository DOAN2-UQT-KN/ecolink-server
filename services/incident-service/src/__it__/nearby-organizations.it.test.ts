/**
 * Organizations near a place, against a real Postgres + PostGIS: the SOS rule (a point, UPCOMING and
 * ACTIVE campaigns, without the SOS's own organization) and the admin area rule (a polygon, every open
 * campaign status). `areas` is never truncated.
 */
import { randomUUID } from "node:crypto";
import type { Sos } from "@prisma/client";
import { CampaignStatus } from "@da2/constants";
import { prisma } from "./setup/test-db";
import { organizationIdsNearArea } from "../modules/organization/nearby-organizations";
import { nearbyOrganizationIds } from "../modules/sos/sos-dispatch";

/** Degrees of latitude per km (roughly). */
const KM = 1 / 111;
type Point = { latitude: number; longitude: number };

async function organization(data: Partial<Point> & { status?: number; deletedAt?: Date } = {}) {
  const { id } = await prisma.organization.create({
    data: {
      name: `Near ${randomUUID()}`,
      slug: `near-${randomUUID()}`,
      logoUrl: "https://example.com/logo.png",
      status: 1,
      members: { create: [{ userId: randomUUID(), role: "OWNER", source: "INTERNAL" }] },
      ...data,
    },
  });
  return id;
}

/** An organization without a location, with one campaign meeting at `point`. */
async function meetingAt(point: Point, status: number, deleted: { campaign?: Date; point?: Date } = {}) {
  const organizationId = await organization();
  await prisma.campaign.create({
    data: {
      title: "Near",
      status,
      organizationId,
      createdBy: randomUUID(),
      deletedAt: deleted.campaign,
      meetingPoints: { create: [{ ...point, radiusKm: 1, deletedAt: deleted.point }] },
    },
  });
  return organizationId;
}

afterAll(async () => {
  await prisma.$disconnect();
});

describe("near an SOS", () => {
  /** Far from the areas and from every other suite's data. */
  const here = { latitude: 9.2, longitude: 104.1 };
  const north = (km: number) => ({ latitude: here.latitude + km * KM, longitude: here.longitude });

  it("own location or an UPCOMING / ACTIVE campaign within 5 km, active, not the SOS's own", async () => {
    const own = await organization(here);
    const expected = [
      await organization(north(4.8)),
      await meetingAt(north(4.8), CampaignStatus.UPCOMING),
      await meetingAt(north(4.8), CampaignStatus.ACTIVE),
    ];
    await organization(north(5.2));
    await organization({ ...here, status: 2 });
    await organization({ ...here, deletedAt: new Date() });
    await meetingAt(north(5.2), CampaignStatus.UPCOMING);
    await meetingAt(here, CampaignStatus.PENDING_COMPLETION);
    await meetingAt(here, CampaignStatus.UPCOMING, { campaign: new Date() });
    await meetingAt(here, CampaignStatus.UPCOMING, { point: new Date() });

    const ids = await prisma.$transaction((tx) => nearbyOrganizationIds(tx, here as Sos, own));
    expect([...ids].sort()).toEqual([...expected].sort());
  });
});

describe("near an area", () => {
  let areaId: number;
  let inside: Point;
  /** 4.9 km and 5.1 km due north of the area's northernmost corner. */
  let near: Point;
  let far: Point;

  beforeAll(async () => {
    // The largest area, whose middle is much more than 5 km from its edge.
    const [a] = await prisma.$queryRaw<Array<Record<"id" | "lat" | "lng" | "nearLat" | "farLat" | "topLng", number>>>`
      WITH a AS (SELECT id, geom FROM areas ORDER BY ST_Area(geom) DESC LIMIT 1),
      top AS (SELECT d.geom::geography AS g FROM a, ST_DumpPoints(a.geom) d ORDER BY ST_Y(d.geom) DESC LIMIT 1)
      SELECT a.id, ST_Y(ST_PointOnSurface(a.geom)) AS lat, ST_X(ST_PointOnSurface(a.geom)) AS lng,
             ST_Y(ST_Project(g, 4900, 0)::geometry) AS "nearLat", ST_Y(ST_Project(g, 5100, 0)::geometry) AS "farLat",
             ST_X(g::geometry) AS "topLng"
      FROM a, top`;
    areaId = a.id;
    inside = { latitude: a.lat, longitude: a.lng };
    near = { latitude: a.nearLat, longitude: a.topLng };
    far = { latitude: a.farLat, longitude: a.topLng };
  });

  it("own location or an open campaign inside or within 5 km of the edge, active", async () => {
    const expected = [
      await organization(inside),
      await organization(near),
      await meetingAt(inside, CampaignStatus.LEGACY_IN_REVIEW),
      await meetingAt(near, CampaignStatus.UPCOMING),
      await meetingAt(near, CampaignStatus.ACTIVE),
      await meetingAt(near, CampaignStatus.PENDING_COMPLETION),
    ];
    const others = [
      await organization(),
      await organization(far),
      await organization({ ...inside, status: 2 }),
      await organization({ ...inside, deletedAt: new Date() }),
      await meetingAt(far, CampaignStatus.UPCOMING),
      await meetingAt(inside, CampaignStatus.COMPLETED),
      await meetingAt(inside, CampaignStatus.UPCOMING, { campaign: new Date() }),
      await meetingAt(inside, CampaignStatus.UPCOMING, { point: new Date() }),
    ];

    const ids = await prisma.$transaction((tx) => organizationIdsNearArea(tx, areaId));
    expect(ids).toEqual(expect.arrayContaining(expected));
    expect(ids.filter((id) => others.includes(id))).toEqual([]);
  });

  it("an unknown area has none", async () => {
    expect(await organizationIdsNearArea(prisma, 999_999_999)).toEqual([]);
  });
});
