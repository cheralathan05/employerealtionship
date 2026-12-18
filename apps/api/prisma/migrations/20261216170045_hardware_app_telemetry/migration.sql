-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "DataQualityIssueType" ADD VALUE 'SYSTEM_SUSPENDED';
ALTER TYPE "DataQualityIssueType" ADD VALUE 'LOW_BATTERY';

-- AlterTable
ALTER TABLE "activity_events" ADD COLUMN     "app_usages" JSONB,
ADD COLUMN     "battery_percent" INTEGER,
ADD COLUMN     "clock_drift_ms" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "is_charging" BOOLEAN,
ADD COLUMN     "is_display_sleeping" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "is_system_suspended" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "monitor_count" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "system_uptime_seconds" INTEGER;

-- AlterTable
ALTER TABLE "devices" ADD COLUMN     "battery_percent" INTEGER,
ADD COLUMN     "is_charging" BOOLEAN,
ADD COLUMN     "is_display_sleeping" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "is_screen_locked" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "last_active_app" VARCHAR(200),
ADD COLUMN     "last_clock_drift_ms" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "monitor_count" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "power_status" VARCHAR(32),
ADD COLUMN     "system_uptime_seconds" INTEGER;
