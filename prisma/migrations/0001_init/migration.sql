-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('STUDENT', 'ADMIN');

-- CreateEnum
CREATE TYPE "PlanType" AS ENUM ('MONTHLY', 'SEMESTER', 'YEAR');

-- CreateEnum
CREATE TYPE "ApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "PaymentMode" AS ENUM ('CASH', 'UPI');

-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('ACTIVE', 'VOIDED', 'CLOSED');

-- CreateEnum
CREATE TYPE "MealType" AS ENUM ('BREAKFAST', 'LUNCH', 'DINNER');

-- CreateEnum
CREATE TYPE "CancellationStatus" AS ENUM ('CANCELLED', 'UNCANCELLED');

-- CreateEnum
CREATE TYPE "QrPassStatus" AS ENUM ('ISSUED', 'SERVED', 'REVOKED', 'NO_SHOW');

-- CreateEnum
CREATE TYPE "ServeMethod" AS ENUM ('SCAN', 'MANUAL');

-- CreateEnum
CREATE TYPE "RefundStatus" AS ENUM ('PENDING', 'REFUNDED');

-- CreateEnum
CREATE TYPE "OtpPurpose" AS ENUM ('REGISTRATION', 'LOGIN', 'PASSWORD_RESET', 'ADD_ADMIN');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "session_version" INTEGER NOT NULL DEFAULT 1,
    "email_verified_at" TIMESTAMP(3),
    "last_login_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_profiles" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "usn" TEXT,
    "released_usn" TEXT,
    "mess_id" TEXT,
    "room_number" TEXT NOT NULL,
    "phone_encrypted" TEXT NOT NULL,
    "photo_thumb_path" TEXT NOT NULL,
    "photo_full_path" TEXT NOT NULL,
    "preferred_plan_type" "PlanType" NOT NULL,
    "approval_status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "rejection_reason" TEXT,
    "suspension_reason" TEXT,
    "consent_accepted_at" TIMESTAMP(3) NOT NULL,
    "submitted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_by_id" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "renewal_requested_at" TIMESTAMP(3),
    "left_mid_plan_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "student_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plans" (
    "id" TEXT NOT NULL,
    "type" "PlanType" NOT NULL,
    "name" TEXT NOT NULL,
    "duration_days" INTEGER NOT NULL,
    "fee_paise" INTEGER NOT NULL,
    "grace_days" INTEGER NOT NULL DEFAULT 5,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriptions" (
    "id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "plan_id" TEXT NOT NULL,
    "plan_type" "PlanType" NOT NULL,
    "amount_paid_paise" INTEGER NOT NULL,
    "payment_mode" "PaymentMode" NOT NULL,
    "reference_note" TEXT,
    "start_date" TEXT NOT NULL,
    "end_date" TEXT NOT NULL,
    "grace_days" INTEGER NOT NULL DEFAULT 5,
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'ACTIVE',
    "approved_by_id" TEXT NOT NULL,
    "approved_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voided_by_id" TEXT,
    "voided_at" TIMESTAMP(3),
    "void_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meal_settings" (
    "id" TEXT NOT NULL,
    "effective_from" TEXT NOT NULL,
    "breakfast_start_min" INTEGER NOT NULL DEFAULT 450,
    "breakfast_end_min" INTEGER NOT NULL DEFAULT 630,
    "lunch_start_min" INTEGER NOT NULL DEFAULT 750,
    "lunch_end_min" INTEGER NOT NULL DEFAULT 900,
    "dinner_start_min" INTEGER NOT NULL DEFAULT 1200,
    "dinner_end_min" INTEGER NOT NULL DEFAULT 1290,
    "cutoff_minutes_before" INTEGER NOT NULL DEFAULT 240,
    "guest_cutoff_minutes_before" INTEGER NOT NULL DEFAULT 120,
    "max_guests_per_host_per_meal" INTEGER NOT NULL DEFAULT 3,
    "refund_value_paise" INTEGER NOT NULL DEFAULT 4000,
    "guest_meal_fee_paise" INTEGER NOT NULL DEFAULT 6000,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "meal_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "terms" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "start_date" TEXT NOT NULL,
    "end_date" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "terms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "menu_items" (
    "id" TEXT NOT NULL,
    "meal_date" TEXT NOT NULL,
    "meal_type" "MealType" NOT NULL,
    "dishes" TEXT[],
    "normalized_dishes" TEXT[],
    "is_meal_closed" BOOLEAN NOT NULL DEFAULT false,
    "closed_reason" TEXT,
    "emergency_window_until" TIMESTAMP(3),
    "updated_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "menu_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "menu_templates" (
    "id" TEXT NOT NULL,
    "day_of_week" INTEGER NOT NULL,
    "meal_type" "MealType" NOT NULL,
    "dishes" TEXT[],
    "normalized_dishes" TEXT[],
    "updated_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "menu_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "menu_cycles" (
    "id" TEXT NOT NULL,
    "cycle_length" INTEGER NOT NULL,
    "day_index" INTEGER NOT NULL,
    "meal_type" "MealType" NOT NULL,
    "dishes" TEXT[],
    "normalized_dishes" TEXT[],
    "anchor_date" TEXT NOT NULL,
    "updated_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "menu_cycles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "menu_history" (
    "id" TEXT NOT NULL,
    "source_type" TEXT NOT NULL,
    "target_key" TEXT NOT NULL,
    "meal_type" "MealType" NOT NULL,
    "before_json" JSONB,
    "after_json" JSONB NOT NULL,
    "changed_by_id" TEXT NOT NULL,
    "changed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "menu_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cancellations" (
    "id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "meal_date" TEXT NOT NULL,
    "meal_type" "MealType" NOT NULL,
    "status" "CancellationStatus" NOT NULL DEFAULT 'CANCELLED',
    "refund_paise" INTEGER NOT NULL,
    "cancelled_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "uncancelled_at" TIMESTAMP(3),
    "is_admin_action" BOOLEAN NOT NULL DEFAULT false,
    "admin_id" TEXT,
    "reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cancellations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meal_snapshots" (
    "id" TEXT NOT NULL,
    "meal_date" TEXT NOT NULL,
    "meal_type" "MealType" NOT NULL,
    "eligible_count" INTEGER NOT NULL,
    "cancelled_count" INTEGER NOT NULL,
    "prebooked_guests" INTEGER NOT NULL,
    "walk_in_buffer" INTEGER NOT NULL DEFAULT 0,
    "prep_count" INTEGER NOT NULL,
    "locked_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "meal_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "qr_passes" (
    "id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "meal_date" TEXT NOT NULL,
    "meal_type" "MealType" NOT NULL,
    "code" TEXT NOT NULL,
    "secret" TEXT NOT NULL,
    "status" "QrPassStatus" NOT NULL DEFAULT 'ISSUED',
    "serve_method" "ServeMethod",
    "served_at" TIMESTAMP(3),
    "served_by_id" TEXT,
    "manual_reason" TEXT,
    "issued_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "qr_passes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guests" (
    "id" TEXT NOT NULL,
    "host_student_id" TEXT,
    "meal_date" TEXT NOT NULL,
    "meal_type" "MealType" NOT NULL,
    "guest_count" INTEGER NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "payment_mode" "PaymentMode" NOT NULL,
    "is_walk_in" BOOLEAN NOT NULL DEFAULT false,
    "qr_codes" TEXT[],
    "qr_secret" TEXT,
    "served_count" INTEGER NOT NULL DEFAULT 0,
    "recorded_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refunds" (
    "id" TEXT NOT NULL,
    "term_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "status" "RefundStatus" NOT NULL DEFAULT 'PENDING',
    "reference_note" TEXT,
    "paid_at" TIMESTAMP(3),
    "paid_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "channel" TEXT NOT NULL DEFAULT 'IN_APP',
    "read_at" TIMESTAMP(3),
    "email_sent_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ratings" (
    "id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "meal_date" TEXT NOT NULL,
    "meal_type" "MealType" NOT NULL,
    "score" INTEGER NOT NULL,
    "comment" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ratings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "complaints" (
    "id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "is_read_by_admin" BOOLEAN NOT NULL DEFAULT false,
    "read_at" TIMESTAMP(3),
    "read_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "complaints_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recipes_cache" (
    "id" TEXT NOT NULL,
    "normalized_dish_name" TEXT NOT NULL,
    "display_name" TEXT NOT NULL,
    "ingredients_json" JSONB NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'GEMINI',
    "edited_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "recipes_cache_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "otp_codes" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "purpose" "OtpPurpose" NOT NULL,
    "code_hash" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 3,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "consumed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "otp_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rate_limits" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "window_start" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "locked_until" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rate_limits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trusted_devices" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "user_agent" TEXT,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "last_used_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trusted_devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_log" (
    "id" TEXT NOT NULL,
    "actor_id" TEXT,
    "actor_role" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "target_type" TEXT NOT NULL,
    "target_id" TEXT NOT NULL,
    "before_json" JSONB,
    "after_json" JSONB,
    "ip_address" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "student_profiles_user_id_key" ON "student_profiles"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "student_profiles_usn_key" ON "student_profiles"("usn");

-- CreateIndex
CREATE UNIQUE INDEX "student_profiles_mess_id_key" ON "student_profiles"("mess_id");

-- CreateIndex
CREATE INDEX "student_profiles_approval_status_submitted_at_idx" ON "student_profiles"("approval_status", "submitted_at");

-- CreateIndex
CREATE UNIQUE INDEX "plans_type_key" ON "plans"("type");

-- CreateIndex
CREATE INDEX "subscriptions_student_id_status_idx" ON "subscriptions"("student_id", "status");

-- CreateIndex
CREATE INDEX "subscriptions_end_date_idx" ON "subscriptions"("end_date");

-- CreateIndex
CREATE UNIQUE INDEX "meal_settings_effective_from_key" ON "meal_settings"("effective_from");

-- CreateIndex
CREATE UNIQUE INDEX "menu_items_meal_date_meal_type_key" ON "menu_items"("meal_date", "meal_type");

-- CreateIndex
CREATE UNIQUE INDEX "menu_templates_day_of_week_meal_type_key" ON "menu_templates"("day_of_week", "meal_type");

-- CreateIndex
CREATE UNIQUE INDEX "menu_cycles_day_index_meal_type_key" ON "menu_cycles"("day_index", "meal_type");

-- CreateIndex
CREATE INDEX "menu_history_target_key_meal_type_idx" ON "menu_history"("target_key", "meal_type");

-- CreateIndex
CREATE INDEX "cancellations_meal_date_meal_type_status_idx" ON "cancellations"("meal_date", "meal_type", "status");

-- CreateIndex
CREATE UNIQUE INDEX "cancellations_student_id_meal_date_meal_type_key" ON "cancellations"("student_id", "meal_date", "meal_type");

-- CreateIndex
CREATE UNIQUE INDEX "meal_snapshots_meal_date_meal_type_key" ON "meal_snapshots"("meal_date", "meal_type");

-- CreateIndex
CREATE UNIQUE INDEX "qr_passes_code_key" ON "qr_passes"("code");

-- CreateIndex
CREATE INDEX "qr_passes_meal_date_meal_type_status_idx" ON "qr_passes"("meal_date", "meal_type", "status");

-- CreateIndex
CREATE UNIQUE INDEX "qr_passes_student_id_meal_date_meal_type_key" ON "qr_passes"("student_id", "meal_date", "meal_type");

-- CreateIndex
CREATE INDEX "guests_meal_date_meal_type_idx" ON "guests"("meal_date", "meal_type");

-- CreateIndex
CREATE UNIQUE INDEX "refunds_term_id_student_id_key" ON "refunds"("term_id", "student_id");

-- CreateIndex
CREATE INDEX "notifications_user_id_read_at_idx" ON "notifications"("user_id", "read_at");

-- CreateIndex
CREATE UNIQUE INDEX "ratings_student_id_meal_date_meal_type_key" ON "ratings"("student_id", "meal_date", "meal_type");

-- CreateIndex
CREATE INDEX "complaints_is_read_by_admin_created_at_idx" ON "complaints"("is_read_by_admin", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "recipes_cache_normalized_dish_name_key" ON "recipes_cache"("normalized_dish_name");

-- CreateIndex
CREATE INDEX "otp_codes_email_purpose_created_at_idx" ON "otp_codes"("email", "purpose", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "rate_limits_key_key" ON "rate_limits"("key");

-- CreateIndex
CREATE UNIQUE INDEX "trusted_devices_token_hash_key" ON "trusted_devices"("token_hash");

-- CreateIndex
CREATE INDEX "trusted_devices_user_id_expires_at_idx" ON "trusted_devices"("user_id", "expires_at");

-- CreateIndex
CREATE INDEX "audit_log_target_type_target_id_idx" ON "audit_log"("target_type", "target_id");

-- CreateIndex
CREATE INDEX "audit_log_created_at_idx" ON "audit_log"("created_at");

-- AddForeignKey
ALTER TABLE "student_profiles" ADD CONSTRAINT "student_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "student_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cancellations" ADD CONSTRAINT "cancellations_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "student_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qr_passes" ADD CONSTRAINT "qr_passes_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "student_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guests" ADD CONSTRAINT "guests_host_student_id_fkey" FOREIGN KEY ("host_student_id") REFERENCES "student_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_term_id_fkey" FOREIGN KEY ("term_id") REFERENCES "terms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "student_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ratings" ADD CONSTRAINT "ratings_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "student_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "complaints" ADD CONSTRAINT "complaints_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "student_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trusted_devices" ADD CONSTRAINT "trusted_devices_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

