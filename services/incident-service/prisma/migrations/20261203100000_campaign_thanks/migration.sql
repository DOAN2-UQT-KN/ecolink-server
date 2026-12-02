-- "Cảm ơn đội dọn" (specs/019-newsfeed): one row per (campaign, user); pressing again deletes it.
-- No points and no event, so nothing else reads it.
CREATE TABLE "campaign_thanks" (
    "campaign_id" UUID         NOT NULL,
    "user_id"     UUID         NOT NULL,
    "created_at"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "campaign_thanks_pkey" PRIMARY KEY ("campaign_id", "user_id"),
    CONSTRAINT "campaign_thanks_campaign_id_fkey" FOREIGN KEY ("campaign_id")
        REFERENCES "campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "campaign_thanks_user_id_idx" ON "campaign_thanks"("user_id");
