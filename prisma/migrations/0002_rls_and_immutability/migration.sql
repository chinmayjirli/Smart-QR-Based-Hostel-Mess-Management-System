-- Sequence for auto-generated, never-reused MESS IDs (e.g., MESS-0001)
CREATE SEQUENCE IF NOT EXISTS "mess_id_seq" START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

-- Enable Row-Level Security (RLS) on every table as a defense-in-depth deny-all backup
-- All application database access occurs strictly server-side via Prisma.
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "student_profiles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "plans" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "subscriptions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "meal_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "terms" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "menu_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "menu_templates" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "menu_cycles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "menu_history" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "cancellations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "meal_snapshots" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "qr_passes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "guests" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "refunds" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "notifications" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ratings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "complaints" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "recipes_cache" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "otp_codes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "rate_limits" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "trusted_devices" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "audit_log" ENABLE ROW LEVEL SECURITY;

-- Explicit deny-all policies for Supabase client roles (anon, authenticated) when present
DO $$
DECLARE
  tbl TEXT;
  tables TEXT[] := ARRAY[
    'users', 'student_profiles', 'plans', 'subscriptions', 'meal_settings',
    'terms', 'menu_items', 'menu_templates', 'menu_cycles', 'menu_history',
    'cancellations', 'meal_snapshots', 'qr_passes', 'guests', 'refunds',
    'notifications', 'ratings', 'complaints', 'recipes_cache', 'otp_codes',
    'rate_limits', 'trusted_devices', 'audit_log'
  ];
BEGIN
  FOREACH tbl IN ARRAY tables LOOP
    EXECUTE format('DROP POLICY IF EXISTS "deny_all_access" ON %I;', tbl);
    EXECUTE format('CREATE POLICY "deny_all_access" ON %I AS RESTRICTIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);', tbl);
  END LOOP;
END $$;

-- Enforce insert-only audit_log at the PostgreSQL database level
CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is insert-only: % operations are forbidden', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "trg_audit_log_immutable" ON "audit_log";
CREATE TRIGGER "trg_audit_log_immutable"
BEFORE UPDATE OR DELETE ON "audit_log"
FOR EACH ROW
EXECUTE FUNCTION prevent_audit_log_mutation();
