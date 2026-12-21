-- UC02: areas an organizer picked from the forecast suggestions for a campaign (snapshot of the run,
-- tier and suggested action at the time), to count campaigns started from an AI suggestion.

-- CreateTable
CREATE TABLE "campaign_area_suggestions" (
    "campaign_id" UUID NOT NULL,
    "cell_key" VARCHAR(48) NOT NULL,
    "version" VARCHAR(40),
    "suggested_action" VARCHAR(32) NOT NULL,
    "risk_level" VARCHAR(8),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "campaign_area_suggestions_pkey" PRIMARY KEY ("campaign_id","cell_key")
);

-- AddForeignKey
ALTER TABLE "campaign_area_suggestions" ADD CONSTRAINT "campaign_area_suggestions_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;
