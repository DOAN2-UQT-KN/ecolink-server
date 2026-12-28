// Imports the training data of the dumpsite-risk model as a new dataset version.
// Usage: ts-node scripts/training-data/import.ts <dumpsite-risk/data_vn> <stats.json> <version> [--activate]
import { readFileSync } from "fs";
import { join } from "path";
import prisma from "../../src/config/prisma.client";
import { parseCsv } from "./csv";

const FEATURES = [
  "dist_main_road",
  "dist_marketplace",
  "dist_canal",
  "dist_entertainment",
  "n_market",
  "n_restaurant",
  "pop_density",
];
const BACKGROUND: Record<string, string> = {
  "nền ngẫu nhiên": "random",
  "nền bắt cặp theo đường": "matched",
};

type Row = Record<string, string>;

function text(row: Row, col: string): string {
  if (!row[col]) throw new Error(`empty or missing column "${col}" in ${JSON.stringify(row)}`);
  return row[col];
}

function num(row: Row, col: string): number {
  const n = Number(text(row, col));
  if (!Number.isFinite(n)) throw new Error(`bad number in column "${col}": ${JSON.stringify(row)}`);
  return n;
}

// The collected coordinates have 7 decimals; the sample file carries float noise after them.
const coordKey = (row: Row) => `${num(row, "lat").toFixed(7)},${num(row, "lon").toFixed(7)}`;

async function main(): Promise<void> {
  const [dir, statsPath, version] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const activate = process.argv.includes("--activate");
  if (!dir || !statsPath || !version) {
    console.error("usage: import.ts <dumpsite-risk/data_vn> <stats.json> <version> [--activate]");
    process.exit(1);
  }
  const read = (file: string) => parseCsv(readFileSync(join(dir, file), "utf-8"));
  const { collectedAt, ...stats } = JSON.parse(readFileSync(statsPath, "utf-8"));

  const pointRows = read("dumpsites_all_r100.csv");
  const points = pointRows.map((r, i) => ({
    version,
    pointId: i + 1,
    source: text(r, "source"),
    province: text(r, "province"),
    siteType: text(r, "site_type"),
    name: r.name || null,
    lat: num(r, "lat"),
    lng: num(r, "lon"),
    geocodeStatus: text(r, "geocode_status"),
    needsReview: text(r, "needs_review") === "True",
    sourceUrl: r.source_url || null,
  }));

  // The sample file numbers its dumps on its own, so a dump is matched to its point by coordinates
  // and a background point follows its parent.
  const pointIdByCoord = new Map(pointRows.map((r, i) => [coordKey(r), i + 1]));
  const sampleRows = read("national/r100_matched.csv");
  const pointIdByParent = new Map(
    sampleRows
      .filter((r) => r.label === "1")
      .map((r) => [text(r, "parent_id"), pointIdByCoord.get(coordKey(r))]),
  );
  const samples = sampleRows.map((r) => {
    const pointId = pointIdByParent.get(text(r, "parent_id"));
    if (!pointId) throw new Error(`sample without a collected point: ${JSON.stringify(r)}`);
    return {
      version,
      pointId,
      label: num(r, "label"),
      lat: num(r, "lat"),
      lng: num(r, "lon"),
      split: text(r, "split3"),
      block10k: text(r, "block10k"),
      features: Object.fromEntries(FEATURES.map((f) => [f, num(r, f)])),
    };
  });

  const results = read("national/compare_all_models.csv").map((r) => {
    const background = BACKGROUND[r.data];
    if (!background) throw new Error(`unknown background "${r.data}"`);
    return {
      version,
      background,
      model: text(r, "model"),
      seed: num(r, "seed"),
      params: r.params,
      aucVal: num(r, "auc_val"),
      aucTest: num(r, "auc_test"),
    };
  });

  await prisma.$transaction(
    async (tx) => {
      if (activate) await tx.trainingDataset.updateMany({ data: { isActive: false } });
      await tx.trainingDataset.create({
        data: { version, collectedAt: new Date(collectedAt), stats, isActive: activate },
      });
      await tx.trainingPoint.createMany({ data: points });
      await tx.trainingSample.createMany({ data: samples });
      await tx.trainingResult.createMany({ data: results });
    },
    { timeout: 120_000 },
  );
  console.log(
    `[training-data] ${version}: ${points.length} points, ${samples.length} samples, ` +
      `${results.length} results${activate ? ", active" : ""}`,
  );
}

main()
  .catch((err) => {
    console.error("[training-data] import failed:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
