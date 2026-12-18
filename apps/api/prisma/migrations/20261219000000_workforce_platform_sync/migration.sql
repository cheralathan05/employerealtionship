-- CreateEnum
CREATE TYPE "InvitationDeliveryStatus" AS ENUM ('DRAFT', 'PENDING', 'SENT', 'DELIVERED', 'FAILED', 'EXPIRED', 'ACCEPTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ScheduleRecurrence" AS ENUM ('ONCE', 'DAILY', 'WEEKLY', 'CUSTOM');

-- CreateEnum
CREATE TYPE "ScheduleSlotType" AS ENUM ('TASK', 'BREAK');

-- CreateEnum
CREATE TYPE "EmployeeRequestStatus" AS ENUM ('SUBMITTED', 'ACKNOWLEDGED', 'IN_PROGRESS', 'WAITING_FOR_EMPLOYEE', 'ESCALATED', 'RESOLVED', 'CLOSED');

-- CreateEnum
CREATE TYPE "RequestPriority" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'URGENT');

-- CreateEnum
CREATE TYPE "BonusDecisionStatus" AS ENUM ('DRAFT', 'PROPOSED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'PUBLISHED', 'CANCELLED', 'PAID');

-- CreateEnum
CREATE TYPE "BonusCategory" AS ENUM ('PERFORMANCE_BONUS', 'TEAM_BONUS', 'FESTIVAL_BONUS', 'ATTENDANCE_BONUS', 'SPECIAL_BONUS');

-- CreateEnum
CREATE TYPE "BonusPaymentStatus" AS ENUM ('PENDING', 'PROCESSING', 'PAID', 'FAILED');

-- CreateEnum
CREATE TYPE "BonusEmailStatus" AS ENUM ('PENDING', 'SENT', 'DELIVERED', 'FAILED');

-- CreateEnum
CREATE TYPE "ChatRoomType" AS ENUM ('DIRECT_ADMIN', 'GROUP');

-- CreateEnum
CREATE TYPE "ChatMemberRole" AS ENUM ('OWNER_ADMIN', 'MODERATOR', 'MEMBER');

-- CreateEnum
CREATE TYPE "ChatMessageType" AS ENUM ('TEXT', 'IMAGE', 'VIDEO', 'DOCUMENT', 'VOICE', 'LINK', 'SYSTEM');

-- CreateEnum
CREATE TYPE "ChatAttachmentKind" AS ENUM ('IMAGE', 'VIDEO', 'DOCUMENT', 'VOICE', 'GROUP_AVATAR');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'MANAGER_MESSAGE';
ALTER TYPE "NotificationType" ADD VALUE 'REQUEST_UPDATED';
ALTER TYPE "NotificationType" ADD VALUE 'PERFORMANCE_PUBLISHED';
ALTER TYPE "NotificationType" ADD VALUE 'RANKING_PUBLISHED';
ALTER TYPE "NotificationType" ADD VALUE 'BONUS_DECISION';
ALTER TYPE "NotificationType" ADD VALUE 'RECOGNITION_AWARDED';
ALTER TYPE "NotificationType" ADD VALUE 'SOP_ASSIGNED';
ALTER TYPE "NotificationType" ADD VALUE 'GOAL_REVIEW';
ALTER TYPE "NotificationType" ADD VALUE 'LEARNING_VERIFIED';
ALTER TYPE "NotificationType" ADD VALUE 'SCHEDULE_TASK_STARTED';
ALTER TYPE "NotificationType" ADD VALUE 'SCHEDULE_BREAK_STARTED';
ALTER TYPE "NotificationType" ADD VALUE 'SCHEDULE_BREAK_ENDED';
ALTER TYPE "NotificationType" ADD VALUE 'SCHEDULE_SESSION_COMPLETED';
ALTER TYPE "NotificationType" ADD VALUE 'CHAT_MESSAGE';
ALTER TYPE "NotificationType" ADD VALUE 'CHAT_GROUP_ADDED';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "UserRole" ADD VALUE 'HR_MANAGER';
ALTER TYPE "UserRole" ADD VALUE 'TEAM_MANAGER';

-- AlterTable
ALTER TABLE "employees" ADD COLUMN     "department_id" UUID,
ADD COLUMN     "reporting_manager_id" UUID,
ADD COLUMN     "responsibilities" TEXT,
ADD COLUMN     "team_id" UUID;

-- AlterTable
ALTER TABLE "invitations" ADD COLUMN     "cancelled_at" TIMESTAMPTZ(6),
ADD COLUMN     "delivery_error" VARCHAR(500),
ADD COLUMN     "delivery_provider" VARCHAR(32),
ADD COLUMN     "delivery_status" "InvitationDeliveryStatus" NOT NULL DEFAULT 'PENDING',
ADD COLUMN     "idempotency_key" VARCHAR(128),
ADD COLUMN     "provider_message_id" VARCHAR(255),
ADD COLUMN     "reporting_manager_id" UUID,
ADD COLUMN     "sent_at" TIMESTAMPTZ(6);

-- AlterTable
ALTER TABLE "password_reset_tokens" ADD COLUMN     "expected_role" "UserRole";

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "email_verified_at" TIMESTAMPTZ(6),
ADD COLUMN     "last_seen_at" TIMESTAMPTZ(6),
ADD COLUMN     "onboarding_completed_at" TIMESTAMPTZ(6);

-- AlterTable
ALTER TABLE "work_sessions" ADD COLUMN     "last_input_at" TIMESTAMPTZ(6);

-- CreateTable
CREATE TABLE "owner_provisioning_tokens" (
    "id" UUID NOT NULL,
    "organization_id" UUID,
    "created_by_user_id" UUID,
    "target_email" VARCHAR(255),
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "used_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "owner_provisioning_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "departments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "description" TEXT,
    "lead_employee_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "departments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "teams" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "department_id" UUID,
    "name" VARCHAR(120) NOT NULL,
    "description" TEXT,
    "objectives" TEXT,
    "manager_employee_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "teams_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_relationship_history" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "previous_manager_id" UUID,
    "new_manager_id" UUID,
    "previous_team_id" UUID,
    "new_team_id" UUID,
    "previous_department" VARCHAR(120),
    "new_department" VARCHAR(120),
    "changed_by_user_id" UUID,
    "reason" VARCHAR(500),
    "effective_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_relationship_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conversations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "manager_employee_id" UUID,
    "subject" VARCHAR(180) NOT NULL,
    "channel_type" VARCHAR(32) NOT NULL DEFAULT 'DIRECT_MANAGER',
    "last_message_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "messages" (
    "id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "sender_user_id" UUID NOT NULL,
    "sender_name" VARCHAR(150) NOT NULL,
    "sender_role" VARCHAR(32) NOT NULL,
    "body" TEXT NOT NULL,
    "read_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_requests" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "request_ref" VARCHAR(48) NOT NULL,
    "employee_id" UUID NOT NULL,
    "assigned_to_user_id" UUID,
    "session_id" UUID,
    "category" VARCHAR(64) NOT NULL,
    "priority" "RequestPriority" NOT NULL DEFAULT 'MEDIUM',
    "status" "EmployeeRequestStatus" NOT NULL DEFAULT 'SUBMITTED',
    "subject" VARCHAR(180) NOT NULL,
    "description" TEXT NOT NULL,
    "attachment_label" VARCHAR(180),
    "resolution_note" TEXT,
    "escalated_at" TIMESTAMPTZ(6),
    "resolved_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "employee_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "request_comments" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "author_user_id" UUID NOT NULL,
    "author_name" VARCHAR(150) NOT NULL,
    "author_role" VARCHAR(32) NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "request_comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "request_internal_notes" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "author_user_id" UUID NOT NULL,
    "author_name" VARCHAR(150) NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "request_internal_notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "performance_frameworks" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "target_role" VARCHAR(100) NOT NULL DEFAULT 'All Roles',
    "description" TEXT,
    "scoring_scale_max" INTEGER NOT NULL DEFAULT 100,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "performance_frameworks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "performance_dimensions" (
    "id" UUID NOT NULL,
    "framework_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "description" TEXT,
    "weight_pct" INTEGER NOT NULL,
    "min_evidence_required" INTEGER NOT NULL DEFAULT 1,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "performance_dimensions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "review_cycles" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "cycle_type" VARCHAR(32) NOT NULL DEFAULT 'QUARTERLY',
    "period_start" DATE NOT NULL,
    "period_end" DATE NOT NULL,
    "status" VARCHAR(32) NOT NULL DEFAULT 'OPEN',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "review_cycles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "performance_evaluations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "framework_id" UUID NOT NULL,
    "cycle_id" UUID,
    "reviewer_user_id" UUID,
    "reviewer_name" VARCHAR(150),
    "period_label" VARCHAR(80) NOT NULL,
    "dimension_scores" JSONB NOT NULL,
    "overall_score" DOUBLE PRECISION,
    "is_insufficient_data" BOOLEAN NOT NULL DEFAULT false,
    "strengths" TEXT,
    "improvement_areas" TEXT,
    "evidence_summary" TEXT,
    "status" VARCHAR(32) NOT NULL DEFAULT 'PUBLISHED',
    "review_dispute_reason" TEXT,
    "published_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "performance_evaluations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "performance_reviews" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "cycle_id" UUID,
    "employee_id" UUID NOT NULL,
    "reviewer_user_id" UUID,
    "reviewer_name" VARCHAR(150),
    "review_type" VARCHAR(32) NOT NULL DEFAULT 'QUARTERLY',
    "status" VARCHAR(40) NOT NULL DEFAULT 'EMPLOYEE_SELF_REVIEW',
    "self_assessment" JSONB,
    "manager_evaluation" JSONB,
    "employee_acknowledged_at" TIMESTAMPTZ(6),
    "employee_disagreement_note" TEXT,
    "published_at" TIMESTAMPTZ(6),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "performance_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ranking_periods" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "category" VARCHAR(64) NOT NULL DEFAULT 'GOAL_ACHIEVEMENT',
    "team_id" UUID,
    "role_filter" VARCHAR(100),
    "period_start" DATE NOT NULL,
    "period_end" DATE NOT NULL,
    "visibility" VARCHAR(40) NOT NULL DEFAULT 'PRIVATE_INDIVIDUAL',
    "criteria_config" JSONB,
    "status" VARCHAR(32) NOT NULL DEFAULT 'PREVIEW',
    "reopen_reason" TEXT,
    "approved_by_user_id" UUID,
    "published_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "ranking_periods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ranking_entries" (
    "id" UUID NOT NULL,
    "ranking_period_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "rank_position" INTEGER,
    "previous_rank" INTEGER,
    "rank_movement" INTEGER,
    "score" DOUBLE PRECISION,
    "is_not_yet_rated" BOOLEAN NOT NULL DEFAULT false,
    "eligibility_state" VARCHAR(40) NOT NULL DEFAULT 'ELIGIBLE',
    "highlights" TEXT,
    "explanation" TEXT NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "ranking_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ranking_review_requests" (
    "id" UUID NOT NULL,
    "ranking_period_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "status" VARCHAR(32) NOT NULL DEFAULT 'PENDING',
    "admin_response" TEXT,
    "reviewed_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "ranking_review_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bonus_programmes" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "category" VARCHAR(64) NOT NULL,
    "currency" VARCHAR(8) NOT NULL DEFAULT 'INR',
    "budget_limit_cents" INTEGER NOT NULL,
    "evaluation_period" VARCHAR(80) NOT NULL,
    "eligibility_criteria" TEXT NOT NULL,
    "status" VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "bonus_programmes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bonus_decisions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "programme_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "nominated_by_user_id" UUID,
    "approver_user_id" UUID,
    "amount_cents" INTEGER NOT NULL,
    "currency" VARCHAR(8) NOT NULL DEFAULT 'INR',
    "status" "BonusDecisionStatus" NOT NULL DEFAULT 'PROPOSED',
    "justification" TEXT NOT NULL,
    "evidence_ref" VARCHAR(200),
    "rejection_reason" TEXT,
    "payment_reference" VARCHAR(120),
    "clarification_request" TEXT,
    "decided_at" TIMESTAMPTZ(6),
    "published_at" TIMESTAMPTZ(6),
    "paid_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "bonus_decisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recognitions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "recipient_employee_id" UUID NOT NULL,
    "nominated_by_user_id" UUID,
    "nominated_by_name" VARCHAR(150),
    "approved_by_user_id" UUID,
    "category" VARCHAR(64) NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "message" TEXT NOT NULL,
    "evidence" TEXT,
    "is_public" BOOLEAN NOT NULL DEFAULT true,
    "status" VARCHAR(32) NOT NULL DEFAULT 'PUBLISHED',
    "published_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recognitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "achievement_badges" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "badge_code" VARCHAR(64) NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "description" VARCHAR(300) NOT NULL,
    "source_record_type" VARCHAR(64) NOT NULL,
    "source_record_id" UUID,
    "awarded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "achievement_badges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sop_documents" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "title" VARCHAR(180) NOT NULL,
    "description" TEXT,
    "category" VARCHAR(64) NOT NULL,
    "owner_user_id" UUID,
    "department_name" VARCHAR(120),
    "target_roles" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "requires_acknowledgement" BOOLEAN NOT NULL DEFAULT true,
    "current_version_num" INTEGER NOT NULL DEFAULT 1,
    "status" VARCHAR(32) NOT NULL DEFAULT 'PUBLISHED',
    "review_due_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "sop_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sop_versions" (
    "id" UUID NOT NULL,
    "sop_id" UUID NOT NULL,
    "version_num" INTEGER NOT NULL,
    "instructions" TEXT NOT NULL,
    "steps" JSONB NOT NULL,
    "attachment_label" VARCHAR(180),
    "change_summary" VARCHAR(300),
    "status" VARCHAR(32) NOT NULL DEFAULT 'PUBLISHED',
    "published_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sop_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sop_assignments" (
    "id" UUID NOT NULL,
    "sop_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "assigned_by_user_id" UUID,
    "due_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sop_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sop_acknowledgements" (
    "id" UUID NOT NULL,
    "sop_id" UUID NOT NULL,
    "sop_version_id" UUID NOT NULL,
    "version_num" INTEGER NOT NULL,
    "employee_id" UUID NOT NULL,
    "completed_steps" JSONB,
    "acknowledged_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sop_acknowledgements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_goals" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "created_by_user_id" UUID,
    "reviewer_user_id" UUID,
    "title" VARCHAR(180) NOT NULL,
    "description" TEXT NOT NULL,
    "priority" VARCHAR(24) NOT NULL DEFAULT 'MEDIUM',
    "success_criteria" TEXT NOT NULL,
    "evidence_note" TEXT,
    "progress_pct" INTEGER NOT NULL DEFAULT 0,
    "requires_approval" BOOLEAN NOT NULL DEFAULT true,
    "status" VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
    "manager_comment" TEXT,
    "active_duration_minutes" INTEGER NOT NULL DEFAULT 5,
    "activated_at" TIMESTAMPTZ(6),
    "deadline_at" TIMESTAMPTZ(6),
    "submitted_at" TIMESTAMPTZ(6),
    "rejected_at" TIMESTAMPTZ(6),
    "start_date" DATE NOT NULL,
    "target_date" DATE NOT NULL,
    "completed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "employee_goals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "goal_email_logs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "goal_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "recipient_email" VARCHAR(255) NOT NULL,
    "event_type" VARCHAR(32) NOT NULL,
    "subject" VARCHAR(255) NOT NULL,
    "status" "BonusEmailStatus" NOT NULL DEFAULT 'PENDING',
    "provider" VARCHAR(32),
    "provider_message_id" VARCHAR(200),
    "error_message" TEXT,
    "sent_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "goal_email_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "goal_milestones" (
    "id" UUID NOT NULL,
    "goal_id" UUID NOT NULL,
    "title" VARCHAR(180) NOT NULL,
    "due_date" DATE,
    "is_completed" BOOLEAN NOT NULL DEFAULT false,
    "evidence_note" TEXT,
    "completed_at" TIMESTAMPTZ(6),
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "goal_milestones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "skills" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "category" VARCHAR(64) NOT NULL DEFAULT 'Technical',
    "current_level" INTEGER NOT NULL DEFAULT 1,
    "target_level" INTEGER NOT NULL DEFAULT 3,
    "verified_by_user_id" UUID,
    "verified_at" TIMESTAMPTZ(6),
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "skills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "learning_plans" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "assigned_by_user_id" UUID,
    "title" VARCHAR(180) NOT NULL,
    "provider" VARCHAR(120),
    "plan_type" VARCHAR(32) NOT NULL DEFAULT 'COURSE',
    "due_date" DATE,
    "evidence_note" TEXT,
    "status" VARCHAR(32) NOT NULL DEFAULT 'ASSIGNED',
    "verified_by_user_id" UUID,
    "verified_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "learning_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_schedules" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "title" VARCHAR(150) NOT NULL,
    "description" TEXT,
    "recurrence" "ScheduleRecurrence" NOT NULL DEFAULT 'DAILY',
    "schedule_date" VARCHAR(10),
    "days_of_week" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "custom_interval_days" INTEGER,
    "timezone" VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
    "is_enabled" BOOLEAN NOT NULL DEFAULT true,
    "is_paused" BOOLEAN NOT NULL DEFAULT false,
    "paused_at" TIMESTAMPTZ(6),
    "skipped_breaks_by_date" JSONB NOT NULL DEFAULT '{}',
    "manually_stopped_date" VARCHAR(10),
    "last_triggered_date" VARCHAR(10),
    "last_triggered_state" VARCHAR(32),
    "last_triggered_slot_id" UUID,
    "last_transition_at" TIMESTAMPTZ(6),
    "active_work_session_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "work_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "schedule_slots" (
    "id" UUID NOT NULL,
    "schedule_id" UUID NOT NULL,
    "slot_type" "ScheduleSlotType" NOT NULL,
    "title" VARCHAR(150) NOT NULL,
    "description" TEXT,
    "start_time" VARCHAR(8) NOT NULL,
    "end_time" VARCHAR(8) NOT NULL,
    "start_seconds_of_day" INTEGER NOT NULL,
    "end_seconds_of_day" INTEGER NOT NULL,
    "duration_seconds" INTEGER NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "schedule_slots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "schedule_execution_events" (
    "id" UUID NOT NULL,
    "schedule_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "slot_id" UUID,
    "event_type" VARCHAR(48) NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "message" VARCHAR(500) NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "schedule_execution_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "smart_ranking_configs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "active_work_weight" INTEGER NOT NULL DEFAULT 25,
    "task_completion_weight" INTEGER NOT NULL DEFAULT 25,
    "task_performance_weight" INTEGER NOT NULL DEFAULT 20,
    "attendance_consistency_weight" INTEGER NOT NULL DEFAULT 15,
    "deadline_adherence_weight" INTEGER NOT NULL DEFAULT 10,
    "schedule_compliance_weight" INTEGER NOT NULL DEFAULT 5,
    "leaderboard_visibility" VARCHAR(24) NOT NULL DEFAULT 'FULL',
    "updated_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "smart_ranking_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "smart_ranking_snapshots" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "period_type" VARCHAR(16) NOT NULL,
    "snapshot_date" VARCHAR(10) NOT NULL,
    "rank_position" INTEGER NOT NULL,
    "score" DECIMAL(5,2) NOT NULL,
    "active_seconds" INTEGER NOT NULL DEFAULT 0,
    "idle_seconds" INTEGER NOT NULL DEFAULT 0,
    "break_seconds" INTEGER NOT NULL DEFAULT 0,
    "completed_tasks" INTEGER NOT NULL DEFAULT 0,
    "attendance_pct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "factors_json" JSONB NOT NULL DEFAULT '[]',
    "reasons" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "improvements" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "smart_ranking_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bonus_payment_batches" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "initiated_by_user_id" UUID NOT NULL,
    "category" "BonusCategory" NOT NULL,
    "reason" TEXT,
    "currency" VARCHAR(8) NOT NULL DEFAULT 'INR',
    "total_amount_cents" INTEGER NOT NULL,
    "recipient_count" INTEGER NOT NULL,
    "provider" VARCHAR(32) NOT NULL,
    "provider_session_id" VARCHAR(180),
    "provider_payment_intent_id" VARCHAR(180),
    "checkout_url" TEXT,
    "status" "BonusPaymentStatus" NOT NULL DEFAULT 'PENDING',
    "idempotency_key" VARCHAR(128) NOT NULL,
    "failure_reason" TEXT,
    "provider_metadata" JSONB NOT NULL DEFAULT '{}',
    "confirmed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "bonus_payment_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bonus_transactions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "initiated_by_user_id" UUID NOT NULL,
    "transaction_code" VARCHAR(64) NOT NULL,
    "idempotency_key" VARCHAR(160) NOT NULL,
    "category" "BonusCategory" NOT NULL,
    "reason" TEXT,
    "amount_cents" INTEGER NOT NULL,
    "currency" VARCHAR(8) NOT NULL DEFAULT 'INR',
    "payment_status" "BonusPaymentStatus" NOT NULL DEFAULT 'PENDING',
    "payment_provider" VARCHAR(32) NOT NULL,
    "provider_transaction_id" VARCHAR(180),
    "provider_status" VARCHAR(64),
    "checkout_url" TEXT,
    "failure_reason" TEXT,
    "email_status" "BonusEmailStatus" NOT NULL DEFAULT 'PENDING',
    "email_message_id" VARCHAR(200),
    "email_error" TEXT,
    "email_sent_at" TIMESTAMPTZ(6),
    "email_delivered_at" TIMESTAMPTZ(6),
    "paid_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "bonus_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bonus_email_logs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "transaction_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "recipient_email" VARCHAR(255) NOT NULL,
    "subject" VARCHAR(255) NOT NULL,
    "status" "BonusEmailStatus" NOT NULL DEFAULT 'PENDING',
    "provider" VARCHAR(32),
    "provider_message_id" VARCHAR(200),
    "error_message" TEXT,
    "sent_at" TIMESTAMPTZ(6),
    "delivered_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bonus_email_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chat_rooms" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "type" "ChatRoomType" NOT NULL DEFAULT 'DIRECT_ADMIN',
    "name" VARCHAR(120),
    "description" TEXT,
    "category" VARCHAR(64),
    "avatar_attachment_id" UUID,
    "direct_employee_id" UUID,
    "team_id" UUID,
    "department_id" UUID,
    "created_by_user_id" UUID NOT NULL,
    "is_announcement_only" BOOLEAN NOT NULL DEFAULT false,
    "last_message_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_message_preview" VARCHAR(240),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "chat_rooms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chat_participants" (
    "id" UUID NOT NULL,
    "room_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "employee_id" UUID,
    "role" "ChatMemberRole" NOT NULL DEFAULT 'MEMBER',
    "unread_count" INTEGER NOT NULL DEFAULT 0,
    "last_read_at" TIMESTAMPTZ(6),
    "last_delivered_at" TIMESTAMPTZ(6),
    "joined_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chat_participants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chat_messages" (
    "id" UUID NOT NULL,
    "room_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "client_message_id" VARCHAR(100),
    "sender_user_id" UUID NOT NULL,
    "sender_name" VARCHAR(150) NOT NULL,
    "sender_role" "UserRole" NOT NULL,
    "type" "ChatMessageType" NOT NULL DEFAULT 'TEXT',
    "body" TEXT NOT NULL,
    "reply_to_message_id" UUID,
    "forwarded_from_message_id" UUID,
    "forwarded_from_label" VARCHAR(160),
    "link_url" VARCHAR(500),
    "link_title" VARCHAR(200),
    "is_pinned" BOOLEAN NOT NULL DEFAULT false,
    "pinned_by_user_id" UUID,
    "pinned_at" TIMESTAMPTZ(6),
    "edited_at" TIMESTAMPTZ(6),
    "deleted_at" TIMESTAMPTZ(6),
    "deleted_by_user_id" UUID,
    "delivered_count" INTEGER NOT NULL DEFAULT 0,
    "read_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "chat_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chat_attachments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "room_id" UUID,
    "message_id" UUID,
    "uploaded_by_user_id" UUID NOT NULL,
    "kind" "ChatAttachmentKind" NOT NULL,
    "original_name" VARCHAR(255) NOT NULL,
    "mime_type" VARCHAR(120) NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "storage_path" VARCHAR(500) NOT NULL,
    "duration_seconds" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chat_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chat_reactions" (
    "id" UUID NOT NULL,
    "message_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "user_name" VARCHAR(150) NOT NULL,
    "emoji" VARCHAR(16) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chat_reactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chat_message_receipts" (
    "id" UUID NOT NULL,
    "message_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "delivered_at" TIMESTAMPTZ(6),
    "read_at" TIMESTAMPTZ(6),

    CONSTRAINT "chat_message_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "owner_provisioning_tokens_token_hash_key" ON "owner_provisioning_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "owner_provisioning_tokens_organization_id_expires_at_idx" ON "owner_provisioning_tokens"("organization_id", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "departments_organization_id_code_key" ON "departments"("organization_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "teams_organization_id_name_key" ON "teams"("organization_id", "name");

-- CreateIndex
CREATE INDEX "employee_relationship_history_employee_id_created_at_idx" ON "employee_relationship_history"("employee_id", "created_at");

-- CreateIndex
CREATE INDEX "conversations_organization_id_employee_id_last_message_at_idx" ON "conversations"("organization_id", "employee_id", "last_message_at");

-- CreateIndex
CREATE INDEX "messages_conversation_id_created_at_idx" ON "messages"("conversation_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "employee_requests_request_ref_key" ON "employee_requests"("request_ref");

-- CreateIndex
CREATE INDEX "employee_requests_organization_id_status_created_at_idx" ON "employee_requests"("organization_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "employee_requests_employee_id_created_at_idx" ON "employee_requests"("employee_id", "created_at");

-- CreateIndex
CREATE INDEX "request_comments_request_id_created_at_idx" ON "request_comments"("request_id", "created_at");

-- CreateIndex
CREATE INDEX "request_internal_notes_request_id_created_at_idx" ON "request_internal_notes"("request_id", "created_at");

-- CreateIndex
CREATE INDEX "performance_frameworks_organization_id_is_active_idx" ON "performance_frameworks"("organization_id", "is_active");

-- CreateIndex
CREATE INDEX "performance_dimensions_framework_id_sort_order_idx" ON "performance_dimensions"("framework_id", "sort_order");

-- CreateIndex
CREATE INDEX "review_cycles_organization_id_status_idx" ON "review_cycles"("organization_id", "status");

-- CreateIndex
CREATE INDEX "performance_evaluations_organization_id_employee_id_created_idx" ON "performance_evaluations"("organization_id", "employee_id", "created_at");

-- CreateIndex
CREATE INDEX "performance_reviews_organization_id_employee_id_created_at_idx" ON "performance_reviews"("organization_id", "employee_id", "created_at");

-- CreateIndex
CREATE INDEX "ranking_periods_organization_id_status_created_at_idx" ON "ranking_periods"("organization_id", "status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "ranking_entries_ranking_period_id_employee_id_key" ON "ranking_entries"("ranking_period_id", "employee_id");

-- CreateIndex
CREATE INDEX "bonus_programmes_organization_id_status_idx" ON "bonus_programmes"("organization_id", "status");

-- CreateIndex
CREATE INDEX "bonus_decisions_organization_id_status_idx" ON "bonus_decisions"("organization_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "bonus_decisions_programme_id_employee_id_key" ON "bonus_decisions"("programme_id", "employee_id");

-- CreateIndex
CREATE INDEX "recognitions_organization_id_status_created_at_idx" ON "recognitions"("organization_id", "status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "achievement_badges_employee_id_badge_code_key" ON "achievement_badges"("employee_id", "badge_code");

-- CreateIndex
CREATE INDEX "sop_documents_organization_id_status_idx" ON "sop_documents"("organization_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "sop_documents_organization_id_code_key" ON "sop_documents"("organization_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "sop_versions_sop_id_version_num_key" ON "sop_versions"("sop_id", "version_num");

-- CreateIndex
CREATE UNIQUE INDEX "sop_assignments_sop_id_employee_id_key" ON "sop_assignments"("sop_id", "employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "sop_acknowledgements_sop_version_id_employee_id_key" ON "sop_acknowledgements"("sop_version_id", "employee_id");

-- CreateIndex
CREATE INDEX "employee_goals_organization_id_employee_id_status_idx" ON "employee_goals"("organization_id", "employee_id", "status");

-- CreateIndex
CREATE INDEX "goal_email_logs_organization_id_goal_id_created_at_idx" ON "goal_email_logs"("organization_id", "goal_id", "created_at");

-- CreateIndex
CREATE INDEX "goal_email_logs_employee_id_created_at_idx" ON "goal_email_logs"("employee_id", "created_at");

-- CreateIndex
CREATE INDEX "goal_milestones_goal_id_sort_order_idx" ON "goal_milestones"("goal_id", "sort_order");

-- CreateIndex
CREATE UNIQUE INDEX "skills_employee_id_name_key" ON "skills"("employee_id", "name");

-- CreateIndex
CREATE INDEX "learning_plans_organization_id_employee_id_status_idx" ON "learning_plans"("organization_id", "employee_id", "status");

-- CreateIndex
CREATE INDEX "work_schedules_employee_id_is_enabled_idx" ON "work_schedules"("employee_id", "is_enabled");

-- CreateIndex
CREATE INDEX "work_schedules_organization_id_employee_id_idx" ON "work_schedules"("organization_id", "employee_id");

-- CreateIndex
CREATE INDEX "schedule_slots_schedule_id_sort_order_idx" ON "schedule_slots"("schedule_id", "sort_order");

-- CreateIndex
CREATE INDEX "schedule_execution_events_employee_id_occurred_at_idx" ON "schedule_execution_events"("employee_id", "occurred_at");

-- CreateIndex
CREATE INDEX "schedule_execution_events_schedule_id_occurred_at_idx" ON "schedule_execution_events"("schedule_id", "occurred_at");

-- CreateIndex
CREATE UNIQUE INDEX "smart_ranking_configs_organization_id_key" ON "smart_ranking_configs"("organization_id");

-- CreateIndex
CREATE INDEX "smart_ranking_snapshots_organization_id_period_type_snapsho_idx" ON "smart_ranking_snapshots"("organization_id", "period_type", "snapshot_date", "rank_position");

-- CreateIndex
CREATE INDEX "smart_ranking_snapshots_employee_id_period_type_snapshot_da_idx" ON "smart_ranking_snapshots"("employee_id", "period_type", "snapshot_date");

-- CreateIndex
CREATE UNIQUE INDEX "smart_ranking_snapshots_organization_id_employee_id_period__key" ON "smart_ranking_snapshots"("organization_id", "employee_id", "period_type", "snapshot_date");

-- CreateIndex
CREATE UNIQUE INDEX "bonus_payment_batches_provider_session_id_key" ON "bonus_payment_batches"("provider_session_id");

-- CreateIndex
CREATE INDEX "bonus_payment_batches_organization_id_status_created_at_idx" ON "bonus_payment_batches"("organization_id", "status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "bonus_payment_batches_organization_id_idempotency_key_key" ON "bonus_payment_batches"("organization_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "bonus_transactions_transaction_code_key" ON "bonus_transactions"("transaction_code");

-- CreateIndex
CREATE INDEX "bonus_transactions_organization_id_employee_id_payment_stat_idx" ON "bonus_transactions"("organization_id", "employee_id", "payment_status");

-- CreateIndex
CREATE INDEX "bonus_transactions_organization_id_paid_at_idx" ON "bonus_transactions"("organization_id", "paid_at");

-- CreateIndex
CREATE INDEX "bonus_transactions_employee_id_payment_status_paid_at_idx" ON "bonus_transactions"("employee_id", "payment_status", "paid_at");

-- CreateIndex
CREATE UNIQUE INDEX "bonus_transactions_organization_id_idempotency_key_key" ON "bonus_transactions"("organization_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "bonus_email_logs_organization_id_transaction_id_created_at_idx" ON "bonus_email_logs"("organization_id", "transaction_id", "created_at");

-- CreateIndex
CREATE INDEX "bonus_email_logs_employee_id_created_at_idx" ON "bonus_email_logs"("employee_id", "created_at");

-- CreateIndex
CREATE INDEX "chat_rooms_organization_id_type_direct_employee_id_idx" ON "chat_rooms"("organization_id", "type", "direct_employee_id");

-- CreateIndex
CREATE INDEX "chat_rooms_organization_id_last_message_at_idx" ON "chat_rooms"("organization_id", "last_message_at");

-- CreateIndex
CREATE INDEX "chat_participants_user_id_unread_count_idx" ON "chat_participants"("user_id", "unread_count");

-- CreateIndex
CREATE UNIQUE INDEX "chat_participants_room_id_user_id_key" ON "chat_participants"("room_id", "user_id");

-- CreateIndex
CREATE INDEX "chat_messages_room_id_created_at_idx" ON "chat_messages"("room_id", "created_at");

-- CreateIndex
CREATE INDEX "chat_messages_room_id_is_pinned_idx" ON "chat_messages"("room_id", "is_pinned");

-- CreateIndex
CREATE UNIQUE INDEX "chat_messages_room_id_client_message_id_key" ON "chat_messages"("room_id", "client_message_id");

-- CreateIndex
CREATE INDEX "chat_attachments_room_id_kind_created_at_idx" ON "chat_attachments"("room_id", "kind", "created_at");

-- CreateIndex
CREATE INDEX "chat_attachments_message_id_idx" ON "chat_attachments"("message_id");

-- CreateIndex
CREATE UNIQUE INDEX "chat_reactions_message_id_user_id_emoji_key" ON "chat_reactions"("message_id", "user_id", "emoji");

-- CreateIndex
CREATE INDEX "chat_message_receipts_user_id_read_at_idx" ON "chat_message_receipts"("user_id", "read_at");

-- CreateIndex
CREATE UNIQUE INDEX "chat_message_receipts_message_id_user_id_key" ON "chat_message_receipts"("message_id", "user_id");

-- CreateIndex
CREATE INDEX "employees_reporting_manager_id_idx" ON "employees"("reporting_manager_id");

-- CreateIndex
CREATE INDEX "employees_team_id_idx" ON "employees"("team_id");

-- CreateIndex
CREATE UNIQUE INDEX "invitations_idempotency_key_key" ON "invitations"("idempotency_key");

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "teams"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_reporting_manager_id_fkey" FOREIGN KEY ("reporting_manager_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owner_provisioning_tokens" ADD CONSTRAINT "owner_provisioning_tokens_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owner_provisioning_tokens" ADD CONSTRAINT "owner_provisioning_tokens_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "departments" ADD CONSTRAINT "departments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "departments" ADD CONSTRAINT "departments_lead_employee_id_fkey" FOREIGN KEY ("lead_employee_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teams" ADD CONSTRAINT "teams_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teams" ADD CONSTRAINT "teams_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teams" ADD CONSTRAINT "teams_manager_employee_id_fkey" FOREIGN KEY ("manager_employee_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_relationship_history" ADD CONSTRAINT "employee_relationship_history_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_relationship_history" ADD CONSTRAINT "employee_relationship_history_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_manager_employee_id_fkey" FOREIGN KEY ("manager_employee_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_requests" ADD CONSTRAINT "employee_requests_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_requests" ADD CONSTRAINT "employee_requests_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_comments" ADD CONSTRAINT "request_comments_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "employee_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_internal_notes" ADD CONSTRAINT "request_internal_notes_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "employee_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_frameworks" ADD CONSTRAINT "performance_frameworks_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_dimensions" ADD CONSTRAINT "performance_dimensions_framework_id_fkey" FOREIGN KEY ("framework_id") REFERENCES "performance_frameworks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_cycles" ADD CONSTRAINT "review_cycles_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_evaluations" ADD CONSTRAINT "performance_evaluations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_evaluations" ADD CONSTRAINT "performance_evaluations_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_evaluations" ADD CONSTRAINT "performance_evaluations_framework_id_fkey" FOREIGN KEY ("framework_id") REFERENCES "performance_frameworks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_evaluations" ADD CONSTRAINT "performance_evaluations_cycle_id_fkey" FOREIGN KEY ("cycle_id") REFERENCES "review_cycles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_reviews" ADD CONSTRAINT "performance_reviews_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_reviews" ADD CONSTRAINT "performance_reviews_cycle_id_fkey" FOREIGN KEY ("cycle_id") REFERENCES "review_cycles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_reviews" ADD CONSTRAINT "performance_reviews_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ranking_periods" ADD CONSTRAINT "ranking_periods_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ranking_periods" ADD CONSTRAINT "ranking_periods_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "teams"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ranking_entries" ADD CONSTRAINT "ranking_entries_ranking_period_id_fkey" FOREIGN KEY ("ranking_period_id") REFERENCES "ranking_periods"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ranking_entries" ADD CONSTRAINT "ranking_entries_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ranking_review_requests" ADD CONSTRAINT "ranking_review_requests_ranking_period_id_fkey" FOREIGN KEY ("ranking_period_id") REFERENCES "ranking_periods"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ranking_review_requests" ADD CONSTRAINT "ranking_review_requests_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bonus_programmes" ADD CONSTRAINT "bonus_programmes_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bonus_decisions" ADD CONSTRAINT "bonus_decisions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bonus_decisions" ADD CONSTRAINT "bonus_decisions_programme_id_fkey" FOREIGN KEY ("programme_id") REFERENCES "bonus_programmes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bonus_decisions" ADD CONSTRAINT "bonus_decisions_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recognitions" ADD CONSTRAINT "recognitions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recognitions" ADD CONSTRAINT "recognitions_recipient_employee_id_fkey" FOREIGN KEY ("recipient_employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "achievement_badges" ADD CONSTRAINT "achievement_badges_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "achievement_badges" ADD CONSTRAINT "achievement_badges_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sop_documents" ADD CONSTRAINT "sop_documents_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sop_versions" ADD CONSTRAINT "sop_versions_sop_id_fkey" FOREIGN KEY ("sop_id") REFERENCES "sop_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sop_assignments" ADD CONSTRAINT "sop_assignments_sop_id_fkey" FOREIGN KEY ("sop_id") REFERENCES "sop_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sop_assignments" ADD CONSTRAINT "sop_assignments_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sop_acknowledgements" ADD CONSTRAINT "sop_acknowledgements_sop_id_fkey" FOREIGN KEY ("sop_id") REFERENCES "sop_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sop_acknowledgements" ADD CONSTRAINT "sop_acknowledgements_sop_version_id_fkey" FOREIGN KEY ("sop_version_id") REFERENCES "sop_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sop_acknowledgements" ADD CONSTRAINT "sop_acknowledgements_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_goals" ADD CONSTRAINT "employee_goals_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_goals" ADD CONSTRAINT "employee_goals_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goal_email_logs" ADD CONSTRAINT "goal_email_logs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goal_email_logs" ADD CONSTRAINT "goal_email_logs_goal_id_fkey" FOREIGN KEY ("goal_id") REFERENCES "employee_goals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goal_email_logs" ADD CONSTRAINT "goal_email_logs_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goal_milestones" ADD CONSTRAINT "goal_milestones_goal_id_fkey" FOREIGN KEY ("goal_id") REFERENCES "employee_goals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "skills" ADD CONSTRAINT "skills_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "skills" ADD CONSTRAINT "skills_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "learning_plans" ADD CONSTRAINT "learning_plans_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "learning_plans" ADD CONSTRAINT "learning_plans_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_schedules" ADD CONSTRAINT "work_schedules_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_schedules" ADD CONSTRAINT "work_schedules_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_slots" ADD CONSTRAINT "schedule_slots_schedule_id_fkey" FOREIGN KEY ("schedule_id") REFERENCES "work_schedules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_execution_events" ADD CONSTRAINT "schedule_execution_events_schedule_id_fkey" FOREIGN KEY ("schedule_id") REFERENCES "work_schedules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_execution_events" ADD CONSTRAINT "schedule_execution_events_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "smart_ranking_configs" ADD CONSTRAINT "smart_ranking_configs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "smart_ranking_snapshots" ADD CONSTRAINT "smart_ranking_snapshots_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "smart_ranking_snapshots" ADD CONSTRAINT "smart_ranking_snapshots_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bonus_payment_batches" ADD CONSTRAINT "bonus_payment_batches_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bonus_transactions" ADD CONSTRAINT "bonus_transactions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bonus_transactions" ADD CONSTRAINT "bonus_transactions_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "bonus_payment_batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bonus_transactions" ADD CONSTRAINT "bonus_transactions_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bonus_email_logs" ADD CONSTRAINT "bonus_email_logs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bonus_email_logs" ADD CONSTRAINT "bonus_email_logs_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "bonus_transactions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bonus_email_logs" ADD CONSTRAINT "bonus_email_logs_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_rooms" ADD CONSTRAINT "chat_rooms_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_rooms" ADD CONSTRAINT "chat_rooms_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "teams"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_rooms" ADD CONSTRAINT "chat_rooms_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_rooms" ADD CONSTRAINT "chat_rooms_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_participants" ADD CONSTRAINT "chat_participants_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "chat_rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_participants" ADD CONSTRAINT "chat_participants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_participants" ADD CONSTRAINT "chat_participants_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "chat_rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_sender_user_id_fkey" FOREIGN KEY ("sender_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_reply_to_message_id_fkey" FOREIGN KEY ("reply_to_message_id") REFERENCES "chat_messages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_attachments" ADD CONSTRAINT "chat_attachments_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "chat_rooms"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_attachments" ADD CONSTRAINT "chat_attachments_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "chat_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_attachments" ADD CONSTRAINT "chat_attachments_uploaded_by_user_id_fkey" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_reactions" ADD CONSTRAINT "chat_reactions_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "chat_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_reactions" ADD CONSTRAINT "chat_reactions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_message_receipts" ADD CONSTRAINT "chat_message_receipts_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "chat_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_message_receipts" ADD CONSTRAINT "chat_message_receipts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

