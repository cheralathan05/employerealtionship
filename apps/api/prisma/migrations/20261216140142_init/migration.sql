-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('ADMIN', 'EMPLOYEE');

-- CreateEnum
CREATE TYPE "EmployeeStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'INVITED');

-- CreateEnum
CREATE TYPE "InvitationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'EXPIRED', 'REVOKED');

-- CreateEnum
CREATE TYPE "SessionStatus" AS ENUM ('WORKING', 'ON_BREAK', 'COMPLETED', 'INTERRUPTED');

-- CreateEnum
CREATE TYPE "OpenBreakRecoveryPolicy" AS ENUM ('CLOSE_AT_CLOCK_OUT', 'CLOSE_AT_LAST_HEARTBEAT');

-- CreateEnum
CREATE TYPE "CorrectionStatus" AS ENUM ('APPLIED', 'PENDING', 'REJECTED');

-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('INVITATION_ACCEPTED', 'ONBOARDING_COMPLETED', 'DEVICE_DISCONNECTED', 'SYNC_FAILURE', 'INCOMPLETE_SESSION', 'TIME_CORRECTION_REQUEST', 'REPORT_GENERATED');

-- CreateTable
CREATE TABLE "organizations" (
    "id" UUID NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "slug" VARCHAR(80) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "organizations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "organization_settings" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "timezone" VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
    "default_daily_target_minutes" INTEGER NOT NULL DEFAULT 480,
    "default_weekly_target_minutes" INTEGER NOT NULL DEFAULT 2400,
    "idle_threshold_seconds" INTEGER NOT NULL DEFAULT 300,
    "activity_bucket_seconds" INTEGER NOT NULL DEFAULT 60,
    "heartbeat_interval_seconds" INTEGER NOT NULL DEFAULT 30,
    "data_retention_days" INTEGER NOT NULL DEFAULT 365,
    "open_break_recovery_policy" "OpenBreakRecoveryPolicy" NOT NULL DEFAULT 'CLOSE_AT_CLOCK_OUT',
    "notify_on_sync_failure" BOOLEAN NOT NULL DEFAULT true,
    "notify_on_incomplete_session" BOOLEAN NOT NULL DEFAULT true,
    "notify_on_device_disconnect" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "organization_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employees" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_code" VARCHAR(50) NOT NULL,
    "full_name" VARCHAR(150) NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "phone" VARCHAR(30),
    "department" VARCHAR(100) NOT NULL,
    "designation" VARCHAR(100) NOT NULL,
    "joining_date" DATE NOT NULL,
    "daily_target_minutes" INTEGER NOT NULL DEFAULT 480,
    "weekly_target_minutes" INTEGER NOT NULL DEFAULT 2400,
    "status" "EmployeeStatus" NOT NULL DEFAULT 'ACTIVE',
    "monitoring_acknowledged_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "employees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_id" UUID,
    "email" VARCHAR(255) NOT NULL,
    "full_name" VARCHAR(150) NOT NULL,
    "password_hash" TEXT NOT NULL,
    "role" "UserRole" NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "last_login_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "user_agent" VARCHAR(500),
    "ip_address" VARCHAR(64),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "password_reset_tokens" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "used_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "password_reset_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invitations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_id" UUID,
    "invited_by_user_id" UUID NOT NULL,
    "full_name" VARCHAR(150) NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "employee_code" VARCHAR(50) NOT NULL,
    "department" VARCHAR(100) NOT NULL,
    "designation" VARCHAR(100) NOT NULL,
    "joining_date" DATE NOT NULL,
    "daily_target_minutes" INTEGER NOT NULL DEFAULT 480,
    "weekly_target_minutes" INTEGER NOT NULL DEFAULT 2400,
    "token_hash" TEXT NOT NULL,
    "status" "InvitationStatus" NOT NULL DEFAULT 'PENDING',
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "accepted_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),
    "last_sent_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "devices" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "device_name" VARCHAR(150) NOT NULL,
    "platform" VARCHAR(50) NOT NULL,
    "os_version" VARCHAR(100),
    "app_version" VARCHAR(50),
    "device_credential_hash" TEXT NOT NULL,
    "last_seen_at" TIMESTAMPTZ(6),
    "last_sync_at" TIMESTAMPTZ(6),
    "sync_pending_count" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "revoked_at" TIMESTAMPTZ(6),
    "revoked_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_sessions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "device_id" UUID,
    "clock_in_at" TIMESTAMPTZ(6) NOT NULL,
    "clock_out_at" TIMESTAMPTZ(6),
    "total_seconds" INTEGER NOT NULL DEFAULT 0,
    "break_seconds" INTEGER NOT NULL DEFAULT 0,
    "net_work_seconds" INTEGER NOT NULL DEFAULT 0,
    "active_seconds" INTEGER NOT NULL DEFAULT 0,
    "idle_seconds" INTEGER NOT NULL DEFAULT 0,
    "unclassified_seconds" INTEGER NOT NULL DEFAULT 0,
    "keyboard_count" INTEGER NOT NULL DEFAULT 0,
    "mouse_click_count" INTEGER NOT NULL DEFAULT 0,
    "mouse_movement_count" INTEGER NOT NULL DEFAULT 0,
    "status" "SessionStatus" NOT NULL DEFAULT 'WORKING',
    "last_heartbeat_at" TIMESTAMPTZ(6),
    "data_quality_flags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "has_data_quality_warning" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "work_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "breaks" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "started_at" TIMESTAMPTZ(6) NOT NULL,
    "ended_at" TIMESTAMPTZ(6),
    "duration_seconds" INTEGER NOT NULL DEFAULT 0,
    "note" VARCHAR(250),
    "recovery_closed" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "breaks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activity_events" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "device_id" UUID,
    "batch_id" UUID NOT NULL,
    "recorded_at" TIMESTAMPTZ(6) NOT NULL,
    "bucket_seconds" INTEGER NOT NULL DEFAULT 60,
    "keyboard_count" INTEGER NOT NULL DEFAULT 0,
    "mouse_click_count" INTEGER NOT NULL DEFAULT 0,
    "mouse_movement_count" INTEGER NOT NULL DEFAULT 0,
    "active_seconds" INTEGER NOT NULL DEFAULT 0,
    "idle_seconds" INTEGER NOT NULL DEFAULT 0,
    "unclassified_seconds" INTEGER NOT NULL DEFAULT 0,
    "is_device_locked" BOOLEAN NOT NULL DEFAULT false,
    "permission_lost" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "activity_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "synchronization_batches" (
    "id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "device_id" UUID,
    "session_id" UUID,
    "status" VARCHAR(32) NOT NULL,
    "records_count" INTEGER NOT NULL DEFAULT 1,
    "error_message" VARCHAR(500),
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "synchronization_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "daily_summaries" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "summary_date" DATE NOT NULL,
    "total_minutes" INTEGER NOT NULL DEFAULT 0,
    "break_minutes" INTEGER NOT NULL DEFAULT 0,
    "net_work_minutes" INTEGER NOT NULL DEFAULT 0,
    "active_minutes" INTEGER NOT NULL DEFAULT 0,
    "idle_minutes" INTEGER NOT NULL DEFAULT 0,
    "unclassified_minutes" INTEGER NOT NULL DEFAULT 0,
    "keyboard_count" INTEGER NOT NULL DEFAULT 0,
    "mouse_click_count" INTEGER NOT NULL DEFAULT 0,
    "mouse_movement_count" INTEGER NOT NULL DEFAULT 0,
    "target_minutes" INTEGER NOT NULL DEFAULT 480,
    "has_data_quality_warning" BOOLEAN NOT NULL DEFAULT false,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "daily_summaries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "session_corrections" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "requested_by_user_id" UUID NOT NULL,
    "approved_by_user_id" UUID,
    "status" "CorrectionStatus" NOT NULL DEFAULT 'APPLIED',
    "reason" TEXT NOT NULL,
    "original_clock_in_at" TIMESTAMPTZ(6) NOT NULL,
    "original_clock_out_at" TIMESTAMPTZ(6),
    "original_break_seconds" INTEGER NOT NULL,
    "corrected_clock_in_at" TIMESTAMPTZ(6),
    "corrected_clock_out_at" TIMESTAMPTZ(6),
    "corrected_break_seconds" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_at" TIMESTAMPTZ(6),

    CONSTRAINT "session_corrections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "monitoring_acknowledgements" (
    "id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "device_id" UUID,
    "version" VARCHAR(32) NOT NULL DEFAULT 'V1.0',
    "acknowledged_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ip_address" VARCHAR(64),

    CONSTRAINT "monitoring_acknowledgements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "recipient_user_id" UUID,
    "type" "NotificationType" NOT NULL,
    "title" VARCHAR(180) NOT NULL,
    "message" TEXT NOT NULL,
    "entity_type" VARCHAR(64),
    "entity_id" UUID,
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "actor_user_id" UUID,
    "action" VARCHAR(100) NOT NULL,
    "entity_type" VARCHAR(100),
    "entity_id" UUID,
    "details" JSONB,
    "ip_address" VARCHAR(64),
    "user_agent" VARCHAR(500),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "organizations_slug_key" ON "organizations"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "organization_settings_organization_id_key" ON "organization_settings"("organization_id");

-- CreateIndex
CREATE INDEX "employees_organization_id_status_idx" ON "employees"("organization_id", "status");

-- CreateIndex
CREATE INDEX "employees_organization_id_department_idx" ON "employees"("organization_id", "department");

-- CreateIndex
CREATE UNIQUE INDEX "employees_organization_id_employee_code_key" ON "employees"("organization_id", "employee_code");

-- CreateIndex
CREATE UNIQUE INDEX "employees_organization_id_email_key" ON "employees"("organization_id", "email");

-- CreateIndex
CREATE UNIQUE INDEX "users_employee_id_key" ON "users"("employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_organization_id_role_idx" ON "users"("organization_id", "role");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_sessions_token_hash_key" ON "refresh_sessions"("token_hash");

-- CreateIndex
CREATE INDEX "refresh_sessions_user_id_expires_at_idx" ON "refresh_sessions"("user_id", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "password_reset_tokens_token_hash_key" ON "password_reset_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "password_reset_tokens_user_id_expires_at_idx" ON "password_reset_tokens"("user_id", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "invitations_token_hash_key" ON "invitations"("token_hash");

-- CreateIndex
CREATE INDEX "invitations_organization_id_status_idx" ON "invitations"("organization_id", "status");

-- CreateIndex
CREATE INDEX "invitations_organization_id_email_idx" ON "invitations"("organization_id", "email");

-- CreateIndex
CREATE UNIQUE INDEX "devices_device_credential_hash_key" ON "devices"("device_credential_hash");

-- CreateIndex
CREATE INDEX "devices_employee_id_is_active_idx" ON "devices"("employee_id", "is_active");

-- CreateIndex
CREATE INDEX "devices_organization_id_last_seen_at_idx" ON "devices"("organization_id", "last_seen_at");

-- CreateIndex
CREATE INDEX "work_sessions_employee_id_clock_in_at_idx" ON "work_sessions"("employee_id", "clock_in_at");

-- CreateIndex
CREATE INDEX "work_sessions_organization_id_clock_in_at_idx" ON "work_sessions"("organization_id", "clock_in_at");

-- CreateIndex
CREATE INDEX "work_sessions_organization_id_status_idx" ON "work_sessions"("organization_id", "status");

-- CreateIndex
CREATE INDEX "breaks_session_id_started_at_idx" ON "breaks"("session_id", "started_at");

-- CreateIndex
CREATE UNIQUE INDEX "activity_events_batch_id_key" ON "activity_events"("batch_id");

-- CreateIndex
CREATE INDEX "activity_events_session_id_recorded_at_idx" ON "activity_events"("session_id", "recorded_at");

-- CreateIndex
CREATE UNIQUE INDEX "synchronization_batches_batch_id_key" ON "synchronization_batches"("batch_id");

-- CreateIndex
CREATE INDEX "synchronization_batches_employee_id_received_at_idx" ON "synchronization_batches"("employee_id", "received_at");

-- CreateIndex
CREATE INDEX "daily_summaries_organization_id_summary_date_idx" ON "daily_summaries"("organization_id", "summary_date");

-- CreateIndex
CREATE UNIQUE INDEX "daily_summaries_employee_id_summary_date_key" ON "daily_summaries"("employee_id", "summary_date");

-- CreateIndex
CREATE INDEX "session_corrections_session_id_created_at_idx" ON "session_corrections"("session_id", "created_at");

-- CreateIndex
CREATE INDEX "monitoring_acknowledgements_employee_id_acknowledged_at_idx" ON "monitoring_acknowledgements"("employee_id", "acknowledged_at");

-- CreateIndex
CREATE INDEX "notifications_organization_id_is_read_created_at_idx" ON "notifications"("organization_id", "is_read", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_organization_id_created_at_idx" ON "audit_logs"("organization_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_actor_user_id_created_at_idx" ON "audit_logs"("actor_user_id", "created_at");

-- AddForeignKey
ALTER TABLE "organization_settings" ADD CONSTRAINT "organization_settings_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_sessions" ADD CONSTRAINT "refresh_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_invited_by_user_id_fkey" FOREIGN KEY ("invited_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "devices" ADD CONSTRAINT "devices_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "devices" ADD CONSTRAINT "devices_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "devices" ADD CONSTRAINT "devices_revoked_by_user_id_fkey" FOREIGN KEY ("revoked_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_sessions" ADD CONSTRAINT "work_sessions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_sessions" ADD CONSTRAINT "work_sessions_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_sessions" ADD CONSTRAINT "work_sessions_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "breaks" ADD CONSTRAINT "breaks_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "work_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_events" ADD CONSTRAINT "activity_events_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "work_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_events" ADD CONSTRAINT "activity_events_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "synchronization_batches" ADD CONSTRAINT "synchronization_batches_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "synchronization_batches" ADD CONSTRAINT "synchronization_batches_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "synchronization_batches" ADD CONSTRAINT "synchronization_batches_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "work_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_summaries" ADD CONSTRAINT "daily_summaries_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_summaries" ADD CONSTRAINT "daily_summaries_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session_corrections" ADD CONSTRAINT "session_corrections_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "work_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session_corrections" ADD CONSTRAINT "session_corrections_requested_by_user_id_fkey" FOREIGN KEY ("requested_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session_corrections" ADD CONSTRAINT "session_corrections_approved_by_user_id_fkey" FOREIGN KEY ("approved_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "monitoring_acknowledgements" ADD CONSTRAINT "monitoring_acknowledgements_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "monitoring_acknowledgements" ADD CONSTRAINT "monitoring_acknowledgements_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_recipient_user_id_fkey" FOREIGN KEY ("recipient_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Tekzow PostgreSQL Database-Level Constraints & Partial Unique Indexes
CREATE UNIQUE INDEX "one_open_session_per_employee" ON "work_sessions"("employee_id") WHERE "clock_out_at" IS NULL;
CREATE UNIQUE INDEX "one_open_break_per_session" ON "breaks"("session_id") WHERE "ended_at" IS NULL;

ALTER TABLE "employees"
  ADD CONSTRAINT "employees_daily_target_nonneg" CHECK ("daily_target_minutes" >= 0),
  ADD CONSTRAINT "employees_weekly_target_nonneg" CHECK ("weekly_target_minutes" >= 0);

ALTER TABLE "work_sessions"
  ADD CONSTRAINT "work_sessions_durations_nonneg" CHECK (
    "total_seconds" >= 0 AND
    "break_seconds" >= 0 AND
    "net_work_seconds" >= 0 AND
    "active_seconds" >= 0 AND
    "idle_seconds" >= 0 AND
    "unclassified_seconds" >= 0 AND
    "keyboard_count" >= 0 AND
    "mouse_click_count" >= 0 AND
    "mouse_movement_count" >= 0
  ),
  ADD CONSTRAINT "work_sessions_clock_order_chk" CHECK ("clock_out_at" IS NULL OR "clock_out_at" >= "clock_in_at");

ALTER TABLE "breaks"
  ADD CONSTRAINT "breaks_duration_nonneg" CHECK ("duration_seconds" >= 0),
  ADD CONSTRAINT "breaks_time_order_chk" CHECK ("ended_at" IS NULL OR "ended_at" >= "started_at");

ALTER TABLE "activity_events"
  ADD CONSTRAINT "activity_events_counts_nonneg" CHECK (
    "bucket_seconds" > 0 AND
    "keyboard_count" >= 0 AND
    "mouse_click_count" >= 0 AND
    "mouse_movement_count" >= 0 AND
    "active_seconds" >= 0 AND
    "idle_seconds" >= 0 AND
    "unclassified_seconds" >= 0
  ),
  ADD CONSTRAINT "activity_events_bucket_sum_chk" CHECK (
    "active_seconds" + "idle_seconds" + "unclassified_seconds" <= "bucket_seconds"
  );

ALTER TABLE "daily_summaries"
  ADD CONSTRAINT "daily_summaries_nonneg" CHECK (
    "total_minutes" >= 0 AND
    "break_minutes" >= 0 AND
    "net_work_minutes" >= 0 AND
    "active_minutes" >= 0 AND
    "idle_minutes" >= 0 AND
    "unclassified_minutes" >= 0 AND
    "keyboard_count" >= 0 AND
    "mouse_click_count" >= 0 AND
    "mouse_movement_count" >= 0 AND
    "target_minutes" >= 0
  );
