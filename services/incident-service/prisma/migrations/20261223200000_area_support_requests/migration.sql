-- One row per organization an admin asked to support an area (specs/028); never updated.
-- RESTRICT: history and running 7-day waits are never lost silently.

-- CreateTable
CREATE TABLE "area_support_requests" (
    "id"                    UUID         NOT NULL,
    "area_id"               INTEGER      NOT NULL,
    "organization_id"       UUID         NOT NULL,
    "sent_by"               UUID         NOT NULL,
    "note"                  VARCHAR(500),
    "approved_report_count" INTEGER      NOT NULL,
    "created_at"            TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "area_support_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "area_support_requests_area_id_created_at_idx" ON "area_support_requests"("area_id", "created_at" DESC);
CREATE INDEX "area_support_requests_organization_id_created_at_idx" ON "area_support_requests"("organization_id", "created_at" DESC);

-- AddForeignKey
ALTER TABLE "area_support_requests" ADD CONSTRAINT "area_support_requests_area_id_fkey"
  FOREIGN KEY ("area_id") REFERENCES "areas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "area_support_requests" ADD CONSTRAINT "area_support_requests_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
