import { PrismaClient, Role } from "@prisma/client";
import { syncFinalized14DayMenu } from "../src/services/menu.service";
import { loadLocalEnvForCli } from "./demo-env";

const LEGACY_DEMO_DISHES = [
  "Jolada Rotti",
  "Ennegayi",
  "Girmit Special",
  "Mysore Pak",
  "Poha Holige",
];

async function main() {
  loadLocalEnvForCli();
  const prisma = new PrismaClient();

  try {
    const admin = await prisma.user.findFirst({
      where: { role: Role.ADMIN, isActive: true },
      orderBy: { createdAt: "asc" },
    });

    // Clear only legacy random demo daily overrides so finalized 14-day rotation takes effect,
    // without disturbing unrelated students, admins, attendance, QR passes, payments, or custom overrides.
    const removedLegacyOverrides = await prisma.menuItem.deleteMany({
      where: {
        dishes: { hasSome: LEGACY_DEMO_DISHES },
      },
    });

    const synced = await syncFinalized14DayMenu({
      ...(admin ? { adminUserId: admin.id } : {}),
      clearWeeklyTemplates: true,
    });

    console.info("Finalized 14-day hostel mess menu applied:", {
      ...synced,
      removedLegacyDemoOverrides: removedLegacyOverrides.count,
    });
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("Menu update failed:", err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
