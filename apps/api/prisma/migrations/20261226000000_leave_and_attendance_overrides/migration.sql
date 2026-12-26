-- CreateEnum
CREATE TYPE "LeaveType" AS ENUM ('PERSONAL', 'SICK', 'CASUAL', 'EARNED', 'EMERGENCY', 'COMPANY_GRANTED', 'UNPAID', 'OTHER');

-- CreateEnum
CREATE TYPE "LeaveStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "LeaveSource" AS ENUM ('EMPLOYEE_REQUEST', 'ADMIN_ASSIGNED');

-- CreateEnum
CREATE TYPE "AttendanceOverrideStatus" AS ENUM ('PRESENT', 'ABSENT', 'LEAVE', 'HALF_DAY', 'HOLIDAY');

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'LEAVE_REQUESTED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'LEAVE_APPROVED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'LEAVE_REJECTED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'LEAVE_ASSIGNED';

-- CreateTable
CREATE TABLE "leave_requests" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "leave_type" "LeaveType" NOT NULL DEFAULT 'PERSONAL',
    "status" "LeaveStatus" NOT NULL DEFAULT 'PENDING',
    "source" "LeaveSource" NOT NULL DEFAULT 'EMPLOYEE_REQUEST',
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "days_count" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "admin_remarks" TEXT,
    "rejection_reason" TEXT,
    "attachment_url" VARCHAR(1000),
    "reviewed_by_user_id" UUID,
    "reviewed_at" TIMESTAMPTZ(6),
    "assigned_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "leave_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_overrides" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "status" "AttendanceOverrideStatus" NOT NULL,
    "remarks" TEXT,
    "leave_request_id" UUID,
    "marked_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "attendance_overrides_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "leave_requests_organization_id_status_created_at_idx" ON "leave_requests"("organization_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "leave_requests_employee_id_start_date_end_date_idx" ON "leave_requests"("employee_id", "start_date", "end_date");

-- CreateIndex
CREATE INDEX "attendance_overrides_organization_id_date_idx" ON "attendance_overrides"("organization_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_overrides_employee_id_date_key" ON "attendance_overrides"("employee_id", "date");

-- AddForeignKey
ALTER TABLE "attendance_overrides" ADD CONSTRAINT "attendance_overrides_leave_request_id_fkey" FOREIGN KEY ("leave_request_id") REFERENCES "leave_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;
