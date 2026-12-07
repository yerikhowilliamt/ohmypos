-- CreateTable
CREATE TABLE "employee_point_entries" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL DEFAULT '',
    "user_id" TEXT NOT NULL,
    "delta" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "given_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_point_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "employee_point_entries_user_id_idx" ON "employee_point_entries"("user_id");

-- CreateIndex
CREATE INDEX "employee_point_entries_tenant_id_idx" ON "employee_point_entries"("tenant_id");

-- AddForeignKey
ALTER TABLE "employee_point_entries" ADD CONSTRAINT "employee_point_entries_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_point_entries" ADD CONSTRAINT "employee_point_entries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_point_entries" ADD CONSTRAINT "employee_point_entries_given_by_user_id_fkey" FOREIGN KEY ("given_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ADR-025 composite tenant keys (raw SQL: Prisma cannot model DEFERRABLE).
-- A point entry cannot name a receiver or giver from another tenant.
ALTER TABLE "employee_point_entries" ADD CONSTRAINT "employee_point_entries_user_id_tenant_id_fkey"
  FOREIGN KEY ("user_id", "tenant_id") REFERENCES "users"("id", "tenant_id")
  ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "employee_point_entries" ADD CONSTRAINT "employee_point_entries_given_by_user_id_tenant_id_fkey"
  FOREIGN KEY ("given_by_user_id", "tenant_id") REFERENCES "users"("id", "tenant_id")
  ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- delta is a non-zero integer within +/-1000 (ADR-027), also enforced in Zod.
ALTER TABLE "employee_point_entries" ADD CONSTRAINT "employee_point_entries_delta_check"
  CHECK ("delta" <> 0 AND "delta" BETWEEN -1000 AND 1000);
