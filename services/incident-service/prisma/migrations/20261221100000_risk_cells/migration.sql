-- Scores of the dumpsite-risk model, imported from its risk_grid.csv (scripts/risk-cells/import.ts).
-- Each import is a run; runs are kept so verdicts and outcomes can be compared with the scores live at
-- the time. The model scores cell centres on the same UTM 48N grid as grid_cell_key(), so a centre's
-- grid_cell_key(lat, lng, grid_size_m) is the cell's key.

-- CreateTable
CREATE TABLE "risk_model_runs" (
    "version"     VARCHAR(40)  NOT NULL,
    "grid_size_m" INTEGER      NOT NULL,
    "cell_count"  INTEGER      NOT NULL,
    "is_active"   BOOLEAN      NOT NULL DEFAULT false,
    "imported_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "risk_model_runs_pkey" PRIMARY KEY ("version")
);

-- At most one active run.
CREATE UNIQUE INDEX "risk_model_runs_one_active_idx" ON "risk_model_runs"("is_active") WHERE "is_active";

-- CreateTable
CREATE TABLE "risk_cells" (
    "version"    VARCHAR(40)      NOT NULL,
    "cell_key"   VARCHAR(48)      NOT NULL,
    "center_lat" DOUBLE PRECISION NOT NULL,
    "center_lng" DOUBLE PRECISION NOT NULL,
    -- relative score of the model (0..1), not a calibrated probability
    "risk"       DOUBLE PRECISION NOT NULL,
    "features"   JSONB,
    CONSTRAINT "risk_cells_pkey" PRIMARY KEY ("version", "cell_key"),
    CONSTRAINT "risk_cells_risk_check" CHECK ("risk" >= 0 AND "risk" <= 1)
);

-- CreateIndex
CREATE INDEX "risk_cells_version_risk_idx" ON "risk_cells"("version", "risk" DESC);

-- AddForeignKey
ALTER TABLE "risk_cells" ADD CONSTRAINT "risk_cells_version_fkey"
  FOREIGN KEY ("version") REFERENCES "risk_model_runs"("version") ON DELETE CASCADE ON UPDATE CASCADE;
