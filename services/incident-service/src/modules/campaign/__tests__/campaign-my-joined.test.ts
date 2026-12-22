const findMany = jest.fn().mockResolvedValue([]);
const count = jest.fn().mockResolvedValue(0);
jest.mock("../../../config/prisma.client", () => ({
  __esModule: true,
  default: { campaign: { findMany: (...a: unknown[]) => findMany(...a), count: (...a: unknown[]) => count(...a) } },
}));

import { campaignRepository } from "../campaign.repository";

const ME = "user-1";
const run = async (filters: Record<string, unknown>) => {
  await campaignRepository.findManyPaginated({
    filters: { myCampaignsUserId: ME, ...filters },
    skip: 0,
    take: 10,
    sortBy: "createdAt",
    sortOrder: "desc",
  } as never);
  return findMany.mock.calls.at(-1)![0].where;
};

describe("findManyPaginated joinedOnly (GET /campaigns/my?joined=true)", () => {
  const joinedClause = { shiftRegistrations: { some: { userId: ME, leftAt: null } } };

  it("keeps only the active-registration clause: no created/managed/org-owner branch", async () => {
    const where = await run({ joinedOnly: true });
    expect(where).toMatchObject(joinedClause);
    expect(where.OR).toBeUndefined();
  });

  it("joined wins over is_owner", async () => {
    const where = await run({ joinedOnly: true, isOwner: true });
    expect(where).toMatchObject(joinedClause);
    expect(where.OR).toBeUndefined();
  });

  it("without joinedOnly the existing branches are unchanged", async () => {
    expect((await run({ isOwner: true })).OR).toHaveLength(3);
    const where = await run({});
    expect(where.OR).toHaveLength(2);
    expect(where.shiftRegistrations).toBeUndefined();
  });
});
