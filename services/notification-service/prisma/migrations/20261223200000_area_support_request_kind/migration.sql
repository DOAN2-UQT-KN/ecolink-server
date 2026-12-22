-- Admin area dashboard (specs/028): an admin asks an organization to support an area.
-- Rollback: enum values cannot be dropped in Postgres without recreating the type.

-- AlterEnum
ALTER TYPE "NotificationKind" ADD VALUE 'AREA_SUPPORT_REQUEST';
