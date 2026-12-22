-- DropIndex
DROP INDEX "user_badge_grants_user_id_badge_id_season_id_key";

-- AlterTable
ALTER TABLE "gift_redemptions" ALTER COLUMN "phone_number" DROP DEFAULT,
ALTER COLUMN "pickup_location" DROP DEFAULT;

-- AlterTable
ALTER TABLE "gifts" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "green_point_transactions" ALTER COLUMN "updated_at" DROP DEFAULT;

-- DropEnum
DROP TYPE "BadgeRuleType";

-- RenameIndex
ALTER INDEX "campaign_reward_awards_campaign_id_user_id_season_id_award_key_" RENAME TO "campaign_reward_awards_campaign_id_user_id_season_id_award__key";

-- RenameIndex
ALTER INDEX "green_point_transactions_resource_idx" RENAME TO "green_point_transactions_resource_type_resource_id_idx";

-- RenameIndex
ALTER INDEX "leaderboard_snapshots_season_id_subject_kind_subject_id_metric_" RENAME TO "leaderboard_snapshots_season_id_subject_kind_subject_id_met_key";

-- RenameIndex
ALTER INDEX "report_milestone_awards_report_id_user_id_season_id_milestone_t" RENAME TO "report_milestone_awards_report_id_user_id_season_id_milesto_key";
