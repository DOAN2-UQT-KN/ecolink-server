import { Prisma } from "@prisma/client";
import prisma from "../../config/prisma.client";

export { prisma };

/** Wipe the tables the outbox tests touch so each test starts clean. */
export async function resetTables(): Promise<void> {
  await prisma.$executeRaw(
    Prisma.sql`TRUNCATE TABLE "outbox_events", "verification_checks", "report_verifications", "reports" RESTART IDENTITY CASCADE`,
  );
}

/**
 * Runs `fn` while the database refuses every outbox event after the first one, so a send fails with
 * part of its rows written.
 */
export async function withFailingOutbox<T>(fn: () => Promise<T>): Promise<T> {
  await prisma.$executeRawUnsafe(`
    CREATE FUNCTION it_fail_outbox() RETURNS trigger AS $$
    BEGIN
      IF EXISTS (SELECT 1 FROM outbox_events) THEN RAISE EXCEPTION 'outbox is down'; END IF;
      RETURN NEW;
    END $$ LANGUAGE plpgsql`);
  try {
    await prisma.$executeRawUnsafe(
      `CREATE TRIGGER it_fail_outbox BEFORE INSERT ON outbox_events FOR EACH ROW EXECUTE FUNCTION it_fail_outbox()`,
    );
    return await fn();
  } finally {
    await prisma.$executeRawUnsafe(`DROP FUNCTION it_fail_outbox() CASCADE`);
  }
}
