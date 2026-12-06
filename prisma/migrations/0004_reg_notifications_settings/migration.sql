-- Make requested plan optional/unused at registration (admin selects plan at approval)
ALTER TABLE "student_profiles" ALTER COLUMN "preferred_plan_type" DROP NOT NULL;

-- Admin settings: default plan for approvals & opt-in email alert on new registrations
ALTER TABLE "meal_settings"
  ADD COLUMN "default_plan_type" "PlanType" NOT NULL DEFAULT 'MONTHLY',
  ADD COLUMN "email_admin_on_new_reg" BOOLEAN NOT NULL DEFAULT false;

-- Notifications metadata & index for unread/recent lookups
ALTER TABLE "notifications"
  ADD COLUMN "type" TEXT NOT NULL DEFAULT 'GENERAL',
  ADD COLUMN "payload_json" JSONB;

CREATE INDEX "notifications_user_id_read_at_created_at_idx"
  ON "notifications"("user_id", "read_at", "created_at");
