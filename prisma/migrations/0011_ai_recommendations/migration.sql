-- Phase 4: AI Recommendation Storage & Admin Review Workflow
-- Additive-only migration. Preserves all existing tables, recipes, menu cycles, and audit_log triggers.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'RecommendationStatus') THEN
    CREATE TYPE "RecommendationStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'APPLIED', 'STALE');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "ai_recommendations" (
  "id" TEXT NOT NULL,
  "meal_date" TEXT NOT NULL,
  "meal_type" "MealType" NOT NULL,
  "menu_source" TEXT NOT NULL,
  "current_dishes" TEXT[] NOT NULL,
  "target_dish_to_replace" TEXT,
  "proposed_dishes" TEXT[] NOT NULL,
  "suggested_dish" TEXT NOT NULL,
  "alternative_dishes" TEXT[] NOT NULL,
  "repetitive_dishes" TEXT[] NOT NULL,
  "variety_suggestions" TEXT[] NOT NULL,
  "reasoning" TEXT NOT NULL,
  "data_considered_json" JSONB NOT NULL,
  "missing_data_notes" TEXT,
  "insufficient_context" BOOLEAN NOT NULL DEFAULT false,
  "recipe_id" TEXT,
  "recipe_version" INTEGER,
  "recipe_availability" TEXT NOT NULL,
  "meal_count_used" INTEGER NOT NULL,
  "meal_count_locked" BOOLEAN NOT NULL DEFAULT false,
  "is_meal_closed_snapshot" BOOLEAN NOT NULL DEFAULT false,
  "context_fingerprint" TEXT NOT NULL,
  "ingredient_summary_json" JSONB,
  "provider" TEXT NOT NULL,
  "model" TEXT NOT NULL,
  "status" "RecommendationStatus" NOT NULL DEFAULT 'PENDING',
  "generated_by_id" TEXT NOT NULL,
  "reviewed_by_id" TEXT,
  "reviewed_at" TIMESTAMP(3),
  "review_note" TEXT,
  "applied_by_id" TEXT,
  "applied_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "ai_recommendations_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ai_recommendations_status_meal_date_meal_type_idx" ON "ai_recommendations"("status", "meal_date", "meal_type");
CREATE INDEX IF NOT EXISTS "ai_recommendations_created_at_idx" ON "ai_recommendations"("created_at" DESC);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ai_recommendations_recipe_id_fkey') THEN
    ALTER TABLE "ai_recommendations"
      ADD CONSTRAINT "ai_recommendations_recipe_id_fkey"
      FOREIGN KEY ("recipe_id") REFERENCES "recipes"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- Enforce defense-in-depth Supabase RLS deny-all policy
ALTER TABLE "ai_recommendations" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "deny_all_access" ON "ai_recommendations";
CREATE POLICY "deny_all_access" ON "ai_recommendations" AS RESTRICTIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);
