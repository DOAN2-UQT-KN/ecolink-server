const post = jest.fn();
jest.mock("axios", () => ({ create: () => ({ post }) }));
jest.mock("../../organization/identity-user.client", () => ({
  filterUserIdsForNotificationKind: async ({ userIds }: { userIds: string[] }) => userIds,
}));

import { enqueueWebsiteNotificationsToUsers } from "../notification-jobs.client";

describe("enqueueWebsiteNotificationsToUsers", () => {
  beforeAll(() => {
    process.env.NOTIFICATION_SERVICE_URL = "http://notification.test";
    process.env.INTERNAL_NOTIFICATION_API_KEY = "test-key";
  });
  beforeEach(() => post.mockReset().mockResolvedValue({ data: { success: true } }));

  it("sends each user their own dedupKey of outbox event and user", async () => {
    await enqueueWebsiteNotificationsToUsers({ kind: "X", userIds: ["u1", "u2"], payload: {}, eventId: "e1" });
    expect(post.mock.calls.map(([, body]) => [body.userId, body.dedupKey])).toEqual([
      ["u1", "e1:u1"],
      ["u2", "e1:u2"],
    ]);
  });

  it("sends no dedupKey outside the outbox", async () => {
    await enqueueWebsiteNotificationsToUsers({ kind: "X", userIds: ["u1"], payload: {} });
    expect(post.mock.calls[0][1]).not.toHaveProperty("dedupKey");
  });
});
