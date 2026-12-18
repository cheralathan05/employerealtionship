-- CreateTable
CREATE TABLE "public_inquiries" (
    "id" UUID NOT NULL,
    "inquiry_ref" VARCHAR(64) NOT NULL,
    "full_name" VARCHAR(120) NOT NULL,
    "work_email" VARCHAR(180) NOT NULL,
    "company_name" VARCHAR(160) NOT NULL,
    "team_size" VARCHAR(40) NOT NULL DEFAULT '10-100',
    "topic" VARCHAR(120) NOT NULL DEFAULT 'Platform Walkthrough',
    "message" TEXT NOT NULL,
    "ip_address" VARCHAR(64),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "public_inquiries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "public_inquiries_inquiry_ref_key" ON "public_inquiries"("inquiry_ref");

-- CreateIndex
CREATE INDEX "public_inquiries_created_at_idx" ON "public_inquiries"("created_at");
