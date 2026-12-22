-- Admin invitations to verify an area's forecast spots (specs/028); never updated.
-- RESTRICT: history and running 7-day waits are never lost silently.

-- CreateTable
CREATE TABLE "area_verification_invitations" (
    "id"             UUID         NOT NULL,
    "area_id"        INTEGER      NOT NULL,
    "version"        VARCHAR(40)  NOT NULL,
    "cell_keys"      TEXT[]       NOT NULL,
    "sent_by"        UUID         NOT NULL,
    "notified_count" INTEGER      NOT NULL,
    "skipped_count"  INTEGER      NOT NULL,
    "created_at"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "area_verification_invitations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "area_verification_invitations_cell_keys_check" CHECK (cardinality("cell_keys") > 0)
);

-- When each resident last got an area verification notification. No area and no position.
CREATE TABLE "resident_verify_notices" (
    "user_id"     UUID         NOT NULL,
    "notified_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "resident_verify_notices_pkey" PRIMARY KEY ("user_id")
);

-- CreateIndex
CREATE INDEX "area_verification_invitations_area_id_created_at_idx" ON "area_verification_invitations"("area_id", "created_at" DESC);
CREATE INDEX "area_verification_invitations_version_idx" ON "area_verification_invitations"("version");

-- AddForeignKey
ALTER TABLE "area_verification_invitations" ADD CONSTRAINT "area_verification_invitations_area_id_fkey"
  FOREIGN KEY ("area_id") REFERENCES "areas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "area_verification_invitations" ADD CONSTRAINT "area_verification_invitations_version_fkey"
  FOREIGN KEY ("version") REFERENCES "risk_model_runs"("version") ON DELETE RESTRICT ON UPDATE CASCADE;
