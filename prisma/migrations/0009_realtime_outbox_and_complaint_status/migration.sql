-- Complaint lifecycle status + admin resolution notes
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ComplaintStatus') THEN
    CREATE TYPE "ComplaintStatus" AS ENUM ('OPEN', 'IN_REVIEW', 'RESOLVED');
  END IF;
END $$;

ALTER TABLE "complaints"
  ADD COLUMN IF NOT EXISTS "status" "ComplaintStatus" NOT NULL DEFAULT 'OPEN',
  ADD COLUMN IF NOT EXISTS "admin_response" TEXT,
  ADD COLUMN IF NOT EXISTS "resolved_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "resolved_by_id" TEXT;

CREATE INDEX IF NOT EXISTS "complaints_student_id_created_at_idx" ON "complaints"("student_id", "created_at");

-- Transactional outbox table for ordered, replayable server-authorized real-time events
CREATE TABLE IF NOT EXISTS "realtime_events" (
  "seq" SERIAL NOT NULL,
  "channel" TEXT NOT NULL,
  "event_type" TEXT NOT NULL,
  "entity_type" TEXT NOT NULL,
  "entity_id" TEXT NOT NULL,
  "payload_json" JSONB NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "realtime_events_pkey" PRIMARY KEY ("seq")
);

CREATE INDEX IF NOT EXISTS "realtime_events_channel_seq_idx" ON "realtime_events"("channel", "seq");
CREATE INDEX IF NOT EXISTS "realtime_events_created_at_idx" ON "realtime_events"("created_at");

-- Preserve strict defense-in-depth Supabase RLS deny-all on realtime_events
ALTER TABLE "realtime_events" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "deny_all_access" ON "realtime_events";
CREATE POLICY "deny_all_access" ON "realtime_events" AS RESTRICTIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);
