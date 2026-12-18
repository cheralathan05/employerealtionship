-- CreateEnum
CREATE TYPE "DataQualityIssueType" AS ENUM ('HEARTBEAT_GAP', 'INCOMPLETE_SESSION', 'INTERRUPTED_SESSION', 'OPEN_BREAK_RECOVERED', 'UNCLASSIFIED_INTERVAL', 'SYNC_FAILURE', 'PERMISSION_LOST', 'DEVICE_LOCKED', 'CLIENT_CLOCK_DRIFT');

-- CreateEnum
CREATE TYPE "DataQualitySeverity" AS ENUM ('LOW', 'MEDIUM', 'HIGH');

-- CreateEnum
CREATE TYPE "DataQualityStatus" AS ENUM ('OPEN', 'ACKNOWLEDGED', 'RESOLVED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'DEVICE_REVOKED';
ALTER TYPE "NotificationType" ADD VALUE 'TIME_CORRECTION_DECISION';
ALTER TYPE "NotificationType" ADD VALUE 'SETTINGS_CHANGED';

-- CreateTable
CREATE TABLE "data_quality_issues" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_id" UUID,
    "session_id" UUID,
    "device_id" UUID,
    "issue_type" "DataQualityIssueType" NOT NULL,
    "severity" "DataQualitySeverity" NOT NULL DEFAULT 'MEDIUM',
    "status" "DataQualityStatus" NOT NULL DEFAULT 'OPEN',
    "title" VARCHAR(180) NOT NULL,
    "explanation" TEXT NOT NULL,
    "recommended_action" TEXT NOT NULL,
    "resolution_note" TEXT,
    "resolved_by_user_id" UUID,
    "detected_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMPTZ(6),

    CONSTRAINT "data_quality_issues_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "data_quality_issues_organization_id_status_detected_at_idx" ON "data_quality_issues"("organization_id", "status", "detected_at");

-- CreateIndex
CREATE INDEX "data_quality_issues_employee_id_status_idx" ON "data_quality_issues"("employee_id", "status");

-- AddForeignKey
ALTER TABLE "data_quality_issues" ADD CONSTRAINT "data_quality_issues_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "data_quality_issues" ADD CONSTRAINT "data_quality_issues_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "data_quality_issues" ADD CONSTRAINT "data_quality_issues_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "work_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "data_quality_issues" ADD CONSTRAINT "data_quality_issues_resolved_by_user_id_fkey" FOREIGN KEY ("resolved_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
