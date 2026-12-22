-- Admin area dashboard (specs/028): residents near an area are asked to check its forecast spots.
-- Rollback: enum values cannot be dropped in Postgres without recreating the type.

-- AlterEnum
ALTER TYPE "NotificationKind" ADD VALUE 'AREA_VERIFY_INVITE';
