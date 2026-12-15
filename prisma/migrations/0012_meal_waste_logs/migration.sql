-- Phase 6: Meal Food-Waste Recording Table
-- Additive-only migration. Preserves all existing tables, recipes, recommendations, and audit_log triggers.

CREATE TABLE IF NOT EXISTS "meal_waste_logs" (
  "id" TEXT NOT NULL,
  "meal_date" TEXT NOT NULL,
  "meal_type" "MealType" NOT NULL,
  "prepared_servings" INTEGER NOT NULL,
  "served_servings" INTEGER NOT NULL,
  "served_exceeds_prepared_exception" TEXT,
  "leftover_food_kg" DOUBLE PRECISION NOT NULL,
  "comparable_prepared_kg" DOUBLE PRECISION,
  "ingredient_wastage_json" JSONB,
  "notes" TEXT,
  "revision_count" INTEGER NOT NULL DEFAULT 1,
  "recorded_by_id" TEXT NOT NULL,
  "updated_by_id" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "meal_waste_logs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "meal_waste_logs_meal_date_meal_type_key" ON "meal_waste_logs"("meal_date", "meal_type");
CREATE INDEX IF NOT EXISTS "meal_waste_logs_meal_date_meal_type_idx" ON "meal_waste_logs"("meal_date" DESC, "meal_type");

-- Enforce defense-in-depth Supabase RLS deny-all policy
ALTER TABLE "meal_waste_logs" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "deny_all_access" ON "meal_waste_logs";
CREATE POLICY "deny_all_access" ON "meal_waste_logs" AS RESTRICTIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);
