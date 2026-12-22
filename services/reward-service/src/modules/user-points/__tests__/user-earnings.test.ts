jest.mock("../../../config/prisma.client", () => ({
  __esModule: true,
  default: { greenPointTransaction: { findMany: jest.fn() } },
}));

import prisma from "../../../config/prisma.client";
import { earningTypesOf, listUserEarnings } from "../user-earnings";

const findMany = prisma.greenPointTransaction.findMany as jest.Mock;

describe("user earnings", () => {
  it("keeps earning types only", () => {
    expect(earningTypesOf(["REPORT_VOTE_MILESTONE", "GIFT_REDEEM", "REPORT_VOTE_MILESTONE"])).toEqual([
      "REPORT_VOTE_MILESTONE",
    ]);
  });

  it("does not query when no type is allowed", async () => {
    findMany.mockClear();
    expect(await listUserEarnings({ userId: "u", types: ["EXPIRE"], since: new Date(0) })).toEqual([]);
    expect(findMany).not.toHaveBeenCalled();
  });

  it("maps the lot expiry and the milestone threshold", async () => {
    const created = new Date("2026-12-01T00:00:00Z");
    const expires = new Date("2027-06-01T00:00:00Z");
    findMany.mockResolvedValueOnce([
      { type: "REPORT_VOTE_MILESTONE", resourceId: "r1", points: 20, createdAt: created, metadata: { threshold: 10 }, lot: { expiresAt: expires } },
      { type: "CAMPAIGN_COMPLETION", resourceId: "c1", points: 40, createdAt: created, metadata: null, lot: null },
    ]);
    const out = await listUserEarnings({ userId: "u", types: ["REPORT_VOTE_MILESTONE", "CAMPAIGN_COMPLETION"], since: new Date(0) });
    expect(out).toEqual([
      { type: "REPORT_VOTE_MILESTONE", resourceId: "r1", points: 20, createdAt: created, expiresAt: expires, threshold: 10 },
      { type: "CAMPAIGN_COMPLETION", resourceId: "c1", points: 40, createdAt: created, expiresAt: null, threshold: null },
    ]);
    expect(findMany.mock.calls[0][0].where).toMatchObject({ userId: "u", type: { in: ["REPORT_VOTE_MILESTONE", "CAMPAIGN_COMPLETION"] } });
  });
});
