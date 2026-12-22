-- UC01 – Xác minh khu vực dự báo. Answers to the dumpsite-risk prompts move from the static snapshot
-- ("lat:lng" site keys) to the cells of a model run, and keep the context they were given in, so the
-- model can later be scored on them (precision on high cells, misses on sampled medium/low cells).

-- risk_site_votes: one answer per (run, cell, user).
ALTER TABLE "risk_site_votes"
  ADD COLUMN "cell_key"      VARCHAR(48),
  ADD COLUMN "model_version" VARCHAR(40),
  -- tier of the cell when the user was asked (high | medium | low); null for snapshot answers
  ADD COLUMN "prompted_tier" VARCHAR(6),
  ADD COLUMN "observed_at"   TIMESTAMP(3),
  -- where the user stood when answering, when they shared it, and how far that was from the cell centre
  ADD COLUMN "observer_lat"  DOUBLE PRECISION,
  ADD COLUMN "observer_lng"  DOUBLE PRECISION,
  ADD COLUMN "distance_m"    DOUBLE PRECISION,
  ALTER COLUMN "address" DROP NOT NULL;

-- Answers given on the static snapshot: same 250 m grid as the runs, but no run (model_version stays null).
UPDATE "risk_site_votes"
SET "cell_key" = grid_cell_key("latitude", "longitude", 250),
    "observed_at" = "updated_at";

ALTER TABLE "risk_site_votes"
  ALTER COLUMN "cell_key" SET NOT NULL,
  ALTER COLUMN "observed_at" SET NOT NULL,
  ALTER COLUMN "observed_at" SET DEFAULT CURRENT_TIMESTAMP,
  ADD CONSTRAINT "risk_site_votes_prompted_tier_check" CHECK ("prompted_tier" IN ('high', 'medium', 'low')),
  ADD CONSTRAINT "risk_site_votes_model_version_fkey"
    FOREIGN KEY ("model_version") REFERENCES "risk_model_runs"("version") ON DELETE SET NULL ON UPDATE CASCADE;

DROP INDEX "risk_site_votes_site_key_user_id_key";
DROP INDEX "risk_site_votes_site_key_verdict_idx";
ALTER TABLE "risk_site_votes" DROP COLUMN "site_key";

CREATE UNIQUE INDEX "risk_site_votes_model_version_cell_key_user_id_key"
  ON "risk_site_votes"("model_version", "cell_key", "user_id");
CREATE INDEX "risk_site_votes_model_version_cell_key_verdict_idx"
  ON "risk_site_votes"("model_version", "cell_key", "verdict");

-- A report created from a "there is trash" answer, tied to the cell that prompted it (true positives,
-- share of new trash points found through the forecast). Never creates a report by itself.
CREATE TABLE "risk_cell_reports" (
    "report_id"  UUID         NOT NULL,
    "version"    VARCHAR(40)  NOT NULL,
    "cell_key"   VARCHAR(48)  NOT NULL,
    "user_id"    UUID         NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "risk_cell_reports_pkey" PRIMARY KEY ("report_id")
);
CREATE INDEX "risk_cell_reports_version_cell_key_idx" ON "risk_cell_reports"("version", "cell_key");
ALTER TABLE "risk_cell_reports" ADD CONSTRAINT "risk_cell_reports_report_id_fkey"
  FOREIGN KEY ("report_id") REFERENCES "reports"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "risk_cell_reports" ADD CONSTRAINT "risk_cell_reports_version_cell_key_fkey"
  FOREIGN KEY ("version", "cell_key") REFERENCES "risk_cells"("version", "cell_key") ON DELETE CASCADE ON UPDATE CASCADE;

-- An organization asks people nearby to check a cell (UC02 "Đề nghị xác minh"). Open requests are
-- asked first; a request counts as answered once the cell has a verdict or a linked report.
CREATE TABLE "risk_cell_verification_requests" (
    "id"              UUID         NOT NULL DEFAULT gen_random_uuid(),
    "version"         VARCHAR(40)  NOT NULL,
    "cell_key"        VARCHAR(48)  NOT NULL,
    "organization_id" UUID         NOT NULL,
    "requested_by"    UUID         NOT NULL,
    "created_at"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "risk_cell_verification_requests_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "risk_cell_verification_requests_version_cell_key_organizati_key"
  ON "risk_cell_verification_requests"("version", "cell_key", "organization_id");
CREATE INDEX "risk_cell_verification_requests_organization_id_idx"
  ON "risk_cell_verification_requests"("organization_id");
ALTER TABLE "risk_cell_verification_requests" ADD CONSTRAINT "risk_cell_verification_requests_version_cell_key_fkey"
  FOREIGN KEY ("version", "cell_key") REFERENCES "risk_cells"("version", "cell_key") ON DELETE CASCADE ON UPDATE CASCADE;
