import { inAppNotificationChannel } from "../in-app.channel";

type Row = { id: string; dedupKey?: string | null };
const rows: Row[] = [];

function insert(data: Omit<Row, "id">): Row {
  const row = { ...data, id: String(rows.length + 1) };
  rows.push(row);
  return row;
}

jest.mock("../../../lib/prisma", () => ({
  prisma: {
    notification: {
      create: async ({ data }: { data: Omit<Row, "id"> }) => insert(data),
      upsert: async ({ where, create }: { where: Row; create: Omit<Row, "id"> }) =>
        rows.find((r) => r.dedupKey === where.dedupKey) ?? insert(create),
    },
  },
}));

jest.mock("../../../modules/templates/notification-template.engine", () => ({
  notificationTemplateEngine: {
    renderWebsiteTemplatesBilingual: () => ({
      en: { title: "t", body: "b" },
      vi: { title: "t", body: "b" },
    }),
  },
}));

const base = { type: "website" as const, kind: "CAMPAIGN_CREATED" as const, userId: "u1" };

beforeEach(() => {
  rows.length = 0;
});

it("creates one notification for two jobs with the same dedupKey", async () => {
  const job = { ...base, dedupKey: "event:u1" };
  const first = await inAppNotificationChannel.deliver(job, {});
  const second = await inAppNotificationChannel.deliver(job, {});

  expect(rows).toHaveLength(1);
  expect(rows[0].dedupKey).toBe("event:u1");
  expect(second.notification).toEqual(first.notification);
});

it("creates a notification per job when there is no dedupKey", async () => {
  await inAppNotificationChannel.deliver(base, {});
  await inAppNotificationChannel.deliver(base, {});

  expect(rows).toHaveLength(2);
});
