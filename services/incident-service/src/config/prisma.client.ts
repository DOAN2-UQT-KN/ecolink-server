import { Prisma, PrismaClient } from "@prisma/client";

// PRISMA_QUERY_EVENTS=1 (integration tests only) emits each query as an event so a test can count
// them (constitution S5: no query per item).
const log: Prisma.PrismaClientOptions["log"] =
  process.env.PRISMA_QUERY_EVENTS === "1"
    ? [{ emit: "event", level: "query" }, { emit: "stdout", level: "error" }]
    : process.env.NODE_ENV === "development"
      ? ["query", "error", "warn"]
      : ["error"];

const prisma = new PrismaClient({ log });

// Handle graceful shutdown
process.on("beforeExit", async () => {
  await prisma.$disconnect();
});

export default prisma;
