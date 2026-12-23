// Gives every organization without an operating area one area: the one at its location, else the lowest id.
// Local and QC only, run by hand. A dry run unless --apply. It cannot tell a production address from a QC
// one: compare the printed address and names with the intended database before using --apply.
// Usage: ts-node scripts/operating-areas/seed.ts --target <local|qc> [--apply --confirm <host:port/database>]
import { parseArgs } from "util";
import { PrismaClient } from "@prisma/client";

/** A message safe to print. Any other error may hold the address or the user, so only its code is shown. */
class Refused extends Error {}

const USAGE = "usage: seed.ts --target <local|qc> [--apply --confirm <host:port/database>]";

// Not src/config/prisma.client: it logs connection errors, which name the user.
// Creating the client loads .env when DATABASE_URL is not set; it does not connect.
const prisma = new PrismaClient();

function readArgs() {
  try {
    const { values } = parseArgs({
      options: { target: { type: "string" }, apply: { type: "boolean" }, confirm: { type: "string" } },
    });
    if (values.target === "local" || values.target === "qc") return values;
  } catch {
    // The parser's message repeats the argument, which could be a URL with a password.
  }
  throw new Refused(USAGE);
}

function databaseUrl() {
  try {
    return new URL(process.env.DATABASE_URL ?? "");
  } catch {
    throw new Refused("DATABASE_URL is missing or not a URL");
  }
}

async function main(): Promise<void> {
  const { target, apply, confirm } = readArgs();
  if (process.env.NODE_ENV === "production") throw new Refused("NODE_ENV is production");
  const url = databaseUrl();
  // It would override the address checked and printed here.
  if (url.searchParams.has("host")) throw new Refused("DATABASE_URL must not have a host parameter");
  if (target === "local" && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
    throw new Refused("--target local needs a DATABASE_URL at localhost");
  }
  const address = `${url.hostname}:${url.port || 5432}${url.pathname}`;
  if (apply && confirm !== address) {
    throw new Refused("--apply needs --confirm with the host:port/database printed by the dry run");
  }

  const result = await prisma.$transaction(
    async (tx) => {
      if (!apply) await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      const [{ ready }] = await tx.$queryRaw<{ ready: boolean }[]>`
        SELECT to_regclass('organization_areas') IS NOT NULL AS ready`;
      if (!ready) throw new Refused("no organization_areas table: deploy the migrations first");
      // Other writers wait, so nobody chooses areas between the count and the insert.
      if (apply) await tx.$executeRaw`LOCK TABLE organization_areas IN SHARE ROW EXCLUSIVE MODE`;

      const count = async () => {
        const [row] = await tx.$queryRaw<{ total: number; chosen: number; located: number; rest: number }[]>`
          SELECT count(*)::int AS total,
                 (count(*) FILTER (WHERE chosen))::int AS chosen,
                 (count(*) FILTER (WHERE NOT chosen AND area_id IS NOT NULL))::int AS located,
                 (count(*) FILTER (WHERE NOT chosen AND area_id IS NULL))::int AS rest
          FROM (
            SELECT EXISTS (SELECT 1 FROM organization_areas a WHERE a.organization_id = o.id) AS chosen,
                   area_id_at(o.latitude, o.longitude) AS area_id
            FROM organizations o WHERE o.deleted_at IS NULL
          ) s`;
        return row;
      };
      const before = await count();
      const names = await tx.organization.findMany({
        where: { deletedAt: null },
        orderBy: { createdAt: "asc" },
        take: 5,
        select: { name: true },
      });
      console.log(`target: ${target}, database: ${address}${apply ? "" : " (dry run)"}`);
      console.log(`organizations: ${before.total}, for example: ${names.map((o) => o.name).join("; ")}`);
      console.log(`already with areas: ${before.chosen}`);
      console.log(`get the area at their location: ${before.located}`);
      console.log(`get the default area: ${before.rest}`);
      if (!apply) return null;

      const inserted = await tx.$executeRaw`
        INSERT INTO organization_areas (organization_id, area_id)
        SELECT o.id, COALESCE(area_id_at(o.latitude, o.longitude), (SELECT min(id) FROM areas))
        FROM organizations o
        WHERE o.deleted_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM organization_areas a WHERE a.organization_id = o.id)`;
      const after = await count();
      return { inserted, left: after.total - after.chosen };
    },
    { timeout: 60_000 },
  );
  // After the commit, so a failed one never reads as done.
  if (result) console.log(`inserted: ${result.inserted}\nstill without an area: ${result.left}`);
}

main()
  .catch((err) => {
    const code = err?.meta?.code ?? err?.code ?? err?.errorCode ?? err?.name;
    console.error("[operating-areas] refused:", err instanceof Refused ? err.message : `database error ${code}`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
