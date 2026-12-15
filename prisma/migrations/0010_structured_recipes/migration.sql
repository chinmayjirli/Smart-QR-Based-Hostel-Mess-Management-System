-- Phase 2: Structured Indian Vegetarian Recipe & Ingredient Tables
-- Additive-only migration. Preserves all existing tables, audit_log immutability triggers, and RecipeCache.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'RecipeStatus') THEN
    CREATE TYPE "RecipeStatus" AS ENUM ('SAMPLE_UNVERIFIED', 'DRAFT', 'APPROVED', 'ARCHIVED');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "recipes" (
  "id" TEXT NOT NULL,
  "normalized_dish_name" TEXT NOT NULL,
  "display_name" TEXT NOT NULL,
  "meal_category" "MealType" NOT NULL,
  "is_vegetarian" BOOLEAN NOT NULL DEFAULT true,
  "description" TEXT,
  "prep_notes" TEXT,
  "status" "RecipeStatus" NOT NULL DEFAULT 'SAMPLE_UNVERIFIED',
  "version" INTEGER NOT NULL DEFAULT 1,
  "source" TEXT NOT NULL DEFAULT 'CURATED_SAMPLE',
  "created_by_id" TEXT,
  "edited_by_id" TEXT,
  "approved_by_id" TEXT,
  "approved_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "recipes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "recipes_normalized_dish_name_key" ON "recipes"("normalized_dish_name");
CREATE INDEX IF NOT EXISTS "recipes_status_meal_category_idx" ON "recipes"("status", "meal_category");

CREATE TABLE IF NOT EXISTS "recipe_ingredients" (
  "id" TEXT NOT NULL,
  "recipe_id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "normalized_name" TEXT NOT NULL,
  "quantity_per_serving" DOUBLE PRECISION NOT NULL,
  "unit" TEXT NOT NULL,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "recipe_ingredients_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "recipe_ingredients_recipe_id_normalized_name_key" ON "recipe_ingredients"("recipe_id", "normalized_name");
CREATE INDEX IF NOT EXISTS "recipe_ingredients_recipe_id_sort_order_idx" ON "recipe_ingredients"("recipe_id", "sort_order");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'recipe_ingredients_recipe_id_fkey') THEN
    ALTER TABLE "recipe_ingredients"
      ADD CONSTRAINT "recipe_ingredients_recipe_id_fkey"
      FOREIGN KEY ("recipe_id") REFERENCES "recipes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "recipe_versions" (
  "id" TEXT NOT NULL,
  "recipe_id" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "display_name" TEXT NOT NULL,
  "meal_category" "MealType" NOT NULL,
  "is_vegetarian" BOOLEAN NOT NULL DEFAULT true,
  "description" TEXT,
  "prep_notes" TEXT,
  "status" "RecipeStatus" NOT NULL,
  "ingredients_snapshot_json" JSONB NOT NULL,
  "changed_by_id" TEXT,
  "change_reason" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "recipe_versions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "recipe_versions_recipe_id_version_key" ON "recipe_versions"("recipe_id", "version");
CREATE INDEX IF NOT EXISTS "recipe_versions_recipe_id_created_at_idx" ON "recipe_versions"("recipe_id", "created_at" DESC);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'recipe_versions_recipe_id_fkey') THEN
    ALTER TABLE "recipe_versions"
      ADD CONSTRAINT "recipe_versions_recipe_id_fkey"
      FOREIGN KEY ("recipe_id") REFERENCES "recipes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- Enforce defense-in-depth Supabase RLS deny-all policies matching 0002_rls_and_immutability
ALTER TABLE "recipes" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "deny_all_access" ON "recipes";
CREATE POLICY "deny_all_access" ON "recipes" AS RESTRICTIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);

ALTER TABLE "recipe_ingredients" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "deny_all_access" ON "recipe_ingredients";
CREATE POLICY "deny_all_access" ON "recipe_ingredients" AS RESTRICTIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);

ALTER TABLE "recipe_versions" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "deny_all_access" ON "recipe_versions";
CREATE POLICY "deny_all_access" ON "recipe_versions" AS RESTRICTIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);
