-- AlterTable
ALTER TABLE "user" ADD COLUMN     "disabled_at" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "support_access" (
    "id" UUID NOT NULL,
    "organization_id" TEXT NOT NULL,
    "admin_user_id" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "ended_at" TIMESTAMPTZ(3),

    CONSTRAINT "support_access_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "audit_log_occurred_at_idx" ON "audit_log"("occurred_at");

-- CreateIndex
CREATE INDEX "support_access_organization_id_started_at_idx" ON "support_access"("organization_id", "started_at");

-- CreateIndex
CREATE INDEX "support_access_admin_user_id_expires_at_idx" ON "support_access"("admin_user_id", "expires_at");
