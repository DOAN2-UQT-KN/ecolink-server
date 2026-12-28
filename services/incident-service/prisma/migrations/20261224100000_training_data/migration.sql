-- Training data of the dumpsite-risk model, imported from its CSV files (scripts/training-data/import.ts).
-- Each import is a dataset version; versions are kept so a model can be traced to the data it learned from.

-- CreateTable
CREATE TABLE "training_datasets" (
    "version"      VARCHAR(40)  NOT NULL,
    "collected_at" DATE         NOT NULL,
    -- counts of the steps whose rows are not stored (queries, articles, raw rows) and of each search round
    "stats"        JSONB        NOT NULL,
    "is_active"    BOOLEAN      NOT NULL DEFAULT false,
    "imported_at"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "training_datasets_pkey" PRIMARY KEY ("version")
);

-- At most one active dataset.
CREATE UNIQUE INDEX "training_datasets_one_active_idx" ON "training_datasets"("is_active") WHERE "is_active";

-- CreateTable
CREATE TABLE "training_points" (
    "version"        VARCHAR(40)      NOT NULL,
    "point_id"       INTEGER          NOT NULL,
    "source"         VARCHAR(20)      NOT NULL,
    "province"       VARCHAR(60)      NOT NULL,
    "site_type"      VARCHAR(30)      NOT NULL,
    "name"           TEXT,
    "lat"            DOUBLE PRECISION NOT NULL,
    "lng"            DOUBLE PRECISION NOT NULL,
    "geocode_status" VARCHAR(20)      NOT NULL,
    "needs_review"   BOOLEAN          NOT NULL,
    "source_url"     TEXT,
    CONSTRAINT "training_points_pkey" PRIMARY KEY ("version", "point_id")
);

-- CreateTable
CREATE TABLE "training_samples" (
    "version"   VARCHAR(40)      NOT NULL,
    -- the collected point: the dump itself (label 1) or the dump this background point is paired with (label 0)
    "point_id"  INTEGER          NOT NULL,
    "label"     SMALLINT         NOT NULL,
    "lat"       DOUBLE PRECISION NOT NULL,
    "lng"       DOUBLE PRECISION NOT NULL,
    "split"     VARCHAR(5)       NOT NULL,
    "block_10k" VARCHAR(20)      NOT NULL,
    "features"  JSONB            NOT NULL,
    CONSTRAINT "training_samples_pkey" PRIMARY KEY ("version", "point_id", "label"),
    CONSTRAINT "training_samples_label_check" CHECK ("label" IN (0, 1)),
    CONSTRAINT "training_samples_split_check" CHECK ("split" IN ('train', 'val', 'test'))
);

-- CreateTable
CREATE TABLE "training_results" (
    "version"    VARCHAR(40)      NOT NULL,
    "background" VARCHAR(10)      NOT NULL,
    "model"      VARCHAR(30)      NOT NULL,
    "seed"       INTEGER          NOT NULL,
    "params"     TEXT             NOT NULL,
    "auc_val"    DOUBLE PRECISION NOT NULL,
    "auc_test"   DOUBLE PRECISION NOT NULL,
    CONSTRAINT "training_results_pkey" PRIMARY KEY ("version", "background", "model", "seed"),
    CONSTRAINT "training_results_background_check" CHECK ("background" IN ('random', 'matched'))
);

-- AddForeignKey
ALTER TABLE "training_points" ADD CONSTRAINT "training_points_version_fkey"
  FOREIGN KEY ("version") REFERENCES "training_datasets"("version") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_samples" ADD CONSTRAINT "training_samples_version_point_id_fkey"
  FOREIGN KEY ("version", "point_id") REFERENCES "training_points"("version", "point_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_results" ADD CONSTRAINT "training_results_version_fkey"
  FOREIGN KEY ("version") REFERENCES "training_datasets"("version") ON DELETE CASCADE ON UPDATE CASCADE;
