ALTER TABLE "notifications" ADD COLUMN "dedupKey" VARCHAR(100) NULL;

CREATE UNIQUE INDEX "notifications_dedupKey_key" ON "notifications"("dedupKey");
