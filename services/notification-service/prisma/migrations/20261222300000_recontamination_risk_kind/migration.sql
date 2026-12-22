-- UC03 re-contamination: people who cleaned an area hear when a verified report shows trash back
-- there, or when the completed campaign left areas in the model's high-risk tier. Rollback: enum
-- values cannot be dropped in Postgres without recreating the type.

-- AlterEnum
ALTER TYPE "NotificationKind" ADD VALUE 'CAMPAIGN_RECONTAMINATION_RISK';
