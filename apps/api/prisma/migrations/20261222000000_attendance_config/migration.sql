ALTER TABLE "organization_settings"
ADD COLUMN IF NOT EXISTS "attendance_config" JSONB NOT NULL DEFAULT '{}'::jsonb;
