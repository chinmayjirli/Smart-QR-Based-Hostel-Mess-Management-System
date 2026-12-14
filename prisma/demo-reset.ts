import { PrismaClient } from "@prisma/client";
import { assertDemoSeedAllowed } from "../src/lib/env";
import { loadLocalEnvForCli } from "./demo-env";

export async function resetDemoDatabase(
  prisma: PrismaClient,
  env: Record<string, string | undefined> = process.env
): Promise<void> {
  assertDemoSeedAllowed("demo:reset", env);

  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      "trusted_devices",
      "rate_limits",
      "otp_codes",
      "email_logs",
      "complaints",
      "ratings",
      "notifications",
      "refunds",
      "guests",
      "qr_passes",
      "meal_snapshots",
      "cancellations",
      "menu_history",
      "menu_cycles",
      "menu_templates",
      "menu_items",
      "recipes_cache",
      "audit_log",
      "realtime_events",
      "subscriptions",
      "student_profiles"
    RESTART IDENTITY CASCADE;
  `);

  // Keep ADMIN accounts, plans, meal_settings, and terms intact.
  await prisma.$executeRawUnsafe(`DELETE FROM "users" WHERE "role" = 'STUDENT';`);
  await prisma.$executeRawUnsafe(`ALTER SEQUENCE "mess_id_seq" RESTART WITH 1;`);
}

async function main() {
  loadLocalEnvForCli();
  const prisma = new PrismaClient();
  try {
    await resetDemoDatabase(prisma, process.env);
    console.info("Demo reset complete (preserved admins, plans, settings, and terms).");
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error("Demo reset failed:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
