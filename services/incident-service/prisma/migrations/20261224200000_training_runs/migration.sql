-- One press of the admin "Train" button: the job runs on GitHub Actions, reads the dataset, compares
-- the models and sends back the scores of the map cells as a new, inactive risk_model_runs version.

-- CreateTable
CREATE TABLE "training_runs" (
    "id"              UUID         NOT NULL DEFAULT gen_random_uuid(),
    "dataset_version" VARCHAR(40)  NOT NULL,
    -- the risk run whose cells are scored again; null when no run was active
    "source_version"  VARCHAR(40),
    "status"          VARCHAR(10)  NOT NULL DEFAULT 'queued',
    "requested_by"    UUID         NOT NULL,
    "best_model"      VARCHAR(30),
    "params"          TEXT,
    "metrics"         JSONB,
    "model_version"   VARCHAR(40),
    "error"           TEXT,
    "created_at"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at"      TIMESTAMP(3),
    "finished_at"     TIMESTAMP(3),
    CONSTRAINT "training_runs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "training_runs_status_check" CHECK ("status" IN ('queued', 'running', 'succeeded', 'failed'))
);

-- At most one run in progress.
CREATE UNIQUE INDEX "training_runs_one_open_idx" ON "training_runs"((true)) WHERE "status" IN ('queued', 'running');

-- CreateIndex
CREATE UNIQUE INDEX "training_runs_model_version_key" ON "training_runs"("model_version");

-- CreateIndex
CREATE INDEX "training_runs_created_at_idx" ON "training_runs"("created_at" DESC);

-- AddForeignKey
ALTER TABLE "training_runs" ADD CONSTRAINT "training_runs_dataset_version_fkey"
  FOREIGN KEY ("dataset_version") REFERENCES "training_datasets"("version") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_runs" ADD CONSTRAINT "training_runs_source_version_fkey"
  FOREIGN KEY ("source_version") REFERENCES "risk_model_runs"("version") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_runs" ADD CONSTRAINT "training_runs_model_version_fkey"
  FOREIGN KEY ("model_version") REFERENCES "risk_model_runs"("version") ON DELETE SET NULL ON UPDATE CASCADE;
