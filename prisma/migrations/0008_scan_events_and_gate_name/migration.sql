-- Add configurable gate_name to meal_settings
ALTER TABLE "meal_settings"
  ADD COLUMN IF NOT EXISTS "gate_name" TEXT NOT NULL DEFAULT 'Dining Gate A';

-- Create insert-only scan_events table for every QR verification attempt
CREATE TABLE IF NOT EXISTS "scan_events" (
  "id" TEXT NOT NULL,
  "admin_id" TEXT NOT NULL,
  "gate_name" TEXT NOT NULL DEFAULT 'Dining Gate A',
  "verdict_code" TEXT NOT NULL,
  "pass_id" TEXT,
  "student_id" TEXT,
  "meal_date" TEXT,
  "meal_type" "MealType",
  "serve_method" "ServeMethod",
  "token_hash" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "scan_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "scan_events_created_at_idx" ON "scan_events"("created_at" DESC);
CREATE INDEX IF NOT EXISTS "scan_events_meal_date_created_at_idx" ON "scan_events"("meal_date", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "scan_events_admin_id_created_at_idx" ON "scan_events"("admin_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "scan_events_pass_id_idx" ON "scan_events"("pass_id");

-- Defense-in-depth RLS deny-all for client DB roles
ALTER TABLE "scan_events" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "deny_all_access" ON "scan_events";
CREATE POLICY "deny_all_access" ON "scan_events" AS RESTRICTIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);

-- Enforce insert-only immutability on scan_events at PostgreSQL level
CREATE OR REPLACE FUNCTION prevent_scan_events_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'scan_events is insert-only: % operations are forbidden', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "trg_scan_events_immutable" ON "scan_events";
CREATE TRIGGER "trg_scan_events_immutable"
BEFORE UPDATE OR DELETE ON "scan_events"
FOR EACH ROW
EXECUTE FUNCTION prevent_scan_events_mutation();
