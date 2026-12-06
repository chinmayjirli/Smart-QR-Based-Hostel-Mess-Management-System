import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import {
  buildNotificationEmail,
  getAppEmailName,
  sendEmail,
  type EmailQuotaStore,
} from "../src/lib/email";

function loadEnvFileIfPresent(filename: string) {
  const fullPath = path.resolve(process.cwd(), filename);
  if (!fs.existsSync(fullPath)) return;
  const content = fs.readFileSync(fullPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let val = line.slice(eqIndex + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

function createNoDbFallbackQuotaStore(): EmailQuotaStore {
  return {
    async countSentLast24h() {
      return 0;
    },
    async isMarkedExhausted() {
      return false;
    },
    async recordSent() {
      // No-op when testing locally without PostgreSQL
    },
    async markExhausted() {
      // No-op when testing locally without PostgreSQL
    },
  };
}

async function main() {
  loadEnvFileIfPresent(".env");
  loadEnvFileIfPresent(".env.local");

  const args = process.argv.slice(2).filter((arg) => arg !== "--");
  const rawRecipient = args[0];
  const parsedEmail = z.string().trim().email().safeParse(rawRecipient);

  if (!parsedEmail.success) {
    console.error("Usage: npm run email:test -- <recipient-email@example.com>");
    process.exitCode = 1;
    return;
  }

  const recipient = parsedEmail.data;
  const appName = getAppEmailName();
  const template = buildNotificationEmail({
    title: `${appName} SMTP Test`,
    body: `This is a manual test email sent from your ${appName} environment at ${new Date().toISOString()}.`,
    appName,
  });

  const hasDatabaseUrl =
    Boolean(process.env.DATABASE_URL) &&
    !process.env.DATABASE_URL?.includes("[PROJECT_REF]") &&
    !process.env.DATABASE_URL?.includes("[PASSWORD]");

  const result = await sendEmail(
    {
      to: recipient,
      subject: template.subject,
      text: template.text,
      html: template.html,
      purpose: "test",
    },
    hasDatabaseUrl ? undefined : { quotaStore: createNoDbFallbackQuotaStore() }
  );

  console.info(
    `Test email processed via provider="${result.provider}" (delivered=${result.delivered}) to ${recipient}.`
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : "Failed to send test email.");
  process.exitCode = 1;
});
