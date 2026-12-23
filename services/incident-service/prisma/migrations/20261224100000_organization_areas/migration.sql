-- Operating areas of an organization (specs/029). Table only: no backfill.

-- CreateTable
CREATE TABLE "organization_areas" (
    "organization_id" UUID    NOT NULL,
    "area_id"         INTEGER NOT NULL,
    CONSTRAINT "organization_areas_pkey" PRIMARY KEY ("organization_id", "area_id")
);

-- CreateIndex
CREATE INDEX "organization_areas_area_id_idx" ON "organization_areas"("area_id");

-- AddForeignKey
ALTER TABLE "organization_areas" ADD CONSTRAINT "organization_areas_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "organization_areas" ADD CONSTRAINT "organization_areas_area_id_fkey"
  FOREIGN KEY ("area_id") REFERENCES "areas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
