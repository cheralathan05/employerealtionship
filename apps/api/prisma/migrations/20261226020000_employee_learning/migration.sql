-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "EmployeeLearningStatus" AS ENUM ('NOT_STARTED', 'IN_PROGRESS', 'COMPLETED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- CreateTable
CREATE TABLE IF NOT EXISTS "employee_learnings" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "skill_name" VARCHAR(120) NOT NULL,
    "skill_key" VARCHAR(120) NOT NULL,
    "level" INTEGER NOT NULL DEFAULT 1,
    "progress" INTEGER NOT NULL DEFAULT 0,
    "start_date" DATE NOT NULL,
    "goal" VARCHAR(300),
    "description" TEXT,
    "status" "EmployeeLearningStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "employee_learnings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "employee_learnings_organization_id_updated_at_idx" ON "employee_learnings"("organization_id", "updated_at");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "employee_learnings_organization_id_skill_key_idx" ON "employee_learnings"("organization_id", "skill_key");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "employee_learnings_employee_id_skill_key_key" ON "employee_learnings"("employee_id", "skill_key");
