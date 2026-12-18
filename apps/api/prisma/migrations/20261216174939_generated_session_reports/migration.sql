-- CreateEnum
CREATE TYPE "ReportGenerationStatus" AS ENUM ('GENERATING', 'READY', 'FAILED');

-- CreateTable
CREATE TABLE "generated_reports" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "session_id" UUID,
    "requested_by_user_id" UUID NOT NULL,
    "report_ref" VARCHAR(64) NOT NULL,
    "report_type" VARCHAR(40) NOT NULL DEFAULT 'SESSION_PDF',
    "status" "ReportGenerationStatus" NOT NULL DEFAULT 'GENERATING',
    "filename" VARCHAR(220) NOT NULL,
    "page_count" INTEGER NOT NULL DEFAULT 7,
    "byte_length" INTEGER NOT NULL DEFAULT 0,
    "timezone" VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
    "is_snapshot" BOOLEAN NOT NULL DEFAULT false,
    "pdf_bytes" BYTEA,
    "error_message" TEXT,
    "generated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "generated_reports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "generated_reports_report_ref_key" ON "generated_reports"("report_ref");

-- CreateIndex
CREATE INDEX "generated_reports_employee_id_generated_at_idx" ON "generated_reports"("employee_id", "generated_at");

-- CreateIndex
CREATE INDEX "generated_reports_session_id_generated_at_idx" ON "generated_reports"("session_id", "generated_at");

-- AddForeignKey
ALTER TABLE "generated_reports" ADD CONSTRAINT "generated_reports_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "generated_reports" ADD CONSTRAINT "generated_reports_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "generated_reports" ADD CONSTRAINT "generated_reports_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "work_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
