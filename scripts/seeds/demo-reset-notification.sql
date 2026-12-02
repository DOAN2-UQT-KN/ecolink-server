-- Demo data reset for notificationdb: drops every notification and pending notification job.
-- Run: docker exec -i postgres-ecolink psql -U postgres -d notificationdb -v ON_ERROR_STOP=1 < scripts/seeds/demo-reset-notification.sql
TRUNCATE notifications, notification_jobs;
