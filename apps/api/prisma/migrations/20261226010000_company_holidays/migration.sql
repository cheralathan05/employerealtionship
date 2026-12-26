-- CreateTable
CREATE TABLE IF NOT EXISTS "company_holidays" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "date" DATE NOT NULL,
    "description" TEXT,
    "scope" VARCHAR(20) NOT NULL DEFAULT 'ALL',
    "departments" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "is_cancelled" BOOLEAN NOT NULL DEFAULT false,
    "created_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "company_holidays_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "company_holidays_organization_id_date_is_cancelled_idx" ON "company_holidays"("organization_id", "date", "is_cancelled");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "company_holidays_organization_id_date_name_key" ON "company_holidays"("organization_id", "date", "name");
