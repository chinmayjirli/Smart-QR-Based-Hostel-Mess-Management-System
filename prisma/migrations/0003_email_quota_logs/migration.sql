-- Track daily transactional email counts without storing any PII or email addresses
CREATE TABLE "email_logs" (
    "id" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "sent_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "email_logs_sent_at_idx" ON "email_logs"("sent_at");
CREATE INDEX "email_logs_purpose_sent_at_idx" ON "email_logs"("purpose", "sent_at");

-- Match repository RLS deny-all defense-in-depth policy (all access via server-side Prisma)
ALTER TABLE "email_logs" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "deny_all_access" ON "email_logs";
CREATE POLICY "deny_all_access" ON "email_logs" AS RESTRICTIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);
