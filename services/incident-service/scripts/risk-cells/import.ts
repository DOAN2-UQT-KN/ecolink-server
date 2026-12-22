// Imports a dumpsite-risk risk_grid.csv (columns lat,lon,risk,<features...>) as a new model run.
// Usage: ts-node scripts/risk-cells/import.ts <risk_grid.csv> <version> [--grid-size 250] [--activate]
import { readFileSync } from "fs";
import { Prisma } from "@prisma/client";
import prisma from "../../src/config/prisma.client";

interface Cell {
  lat: number;
  lng: number;
  risk: number;
  features: Record<string, number>;
}

const BATCH = 1000;

function parseCsv(path: string): Cell[] {
  const [header, ...lines] = readFileSync(path, "utf-8").trim().split(/\r?\n/);
  const cols = header.split(",");
  const [iLat, iLon, iRisk] = ["lat", "lon", "risk"].map((c) => cols.indexOf(c));
  if (iLat < 0 || iLon < 0 || iRisk < 0) throw new Error(`${path}: needs columns lat, lon, risk`);

  const cells: Cell[] = [];
  lines.forEach((line, n) => {
    const v = line.split(",").map(Number);
    const cell: Cell = { lat: v[iLat], lng: v[iLon], risk: v[iRisk], features: {} };
    cols.forEach((c, i) => {
      if (i !== iLat && i !== iLon && i !== iRisk) cell.features[c] = v[i];
    });
    // A bad row means a broken model output: stop, regenerate it, never import part of a run.
    const inVn = cell.lat >= 8 && cell.lat <= 24 && cell.lng >= 102 && cell.lng <= 110;
    if (![cell.lat, cell.lng, cell.risk].every(Number.isFinite) || cell.risk < 0 || cell.risk > 1 || !inVn) {
      throw new Error(`${path} line ${n + 2}: bad lat/lon/risk "${line}"`);
    }
    cells.push(cell);
  });
  return cells;
}

async function main(): Promise<void> {
  const [path, version] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const sizeArg = process.argv.indexOf("--grid-size");
  const gridSizeM = sizeArg > 0 ? Number(process.argv[sizeArg + 1]) : 250;
  const activate = process.argv.includes("--activate");
  if (!path || !version || !Number.isInteger(gridSizeM) || gridSizeM <= 0) {
    console.error("usage: import.ts <risk_grid.csv> <version> [--grid-size 250] [--activate]");
    process.exit(1);
  }

  const cells = parseCsv(path);
  await prisma.$transaction(
    async (tx) => {
      await tx.riskModelRun.create({ data: { version, gridSizeM, cellCount: cells.length } });
      for (let i = 0; i < cells.length; i += BATCH) {
        const b = cells.slice(i, i + BATCH);
        // Keys come from the DB's grid_cell_key() so they match grid_cells exactly; two centres in one
        // key (a wrong --grid-size) break the primary key and abort the import.
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO "risk_cells" ("version", "cell_key", "center_lat", "center_lng", "risk", "features", "area_id")
          SELECT ${version}, grid_cell_key(t.lat, t.lng, ${gridSizeM}::int), t.lat, t.lng, t.risk, t.features, area_id_at(t.lat, t.lng)
          FROM unnest(${b.map((c) => c.lat)}::float8[], ${b.map((c) => c.lng)}::float8[],
                      ${b.map((c) => c.risk)}::float8[], ${b.map((c) => JSON.stringify(c.features))}::jsonb[])
               AS t(lat, lng, risk, features)`);
      }
      if (activate) {
        await tx.riskModelRun.updateMany({ where: { isActive: true }, data: { isActive: false } });
        await tx.riskModelRun.update({ where: { version }, data: { isActive: true, publishedAt: new Date() } });
      }
    },
    { timeout: 120_000 },
  );
  console.log(`[risk-cells] ${version}: ${cells.length} cells of ${gridSizeM} m${activate ? ", active" : ""}`);
}

main()
  .catch((err) => {
    console.error("[risk-cells] import failed:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
