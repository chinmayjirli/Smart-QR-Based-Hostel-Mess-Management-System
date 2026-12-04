import { PrismaClient } from "@prisma/client";
import { seedDemoDataset } from "./demo-seed";

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing to reset database in production environment.");
  }

  const prisma = new PrismaClient();
  try {
    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE
        "trusted_devices",
        "rate_limits",
        "otp_codes",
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
        "terms",
        "meal_settings",
        "subscriptions",
        "plans",
        "student_profiles",
        "users"
      RESTART IDENTITY CASCADE;
    `);
    await prisma.$executeRawUnsafe(`ALTER SEQUENCE "mess_id_seq" RESTART WITH 1;`);

    const summary = await seedDemoDataset(prisma);
    console.info("Demo reset & re-seed complete:", summary);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("Demo reset failed:", err);
  process.exitCode = 1;
});
