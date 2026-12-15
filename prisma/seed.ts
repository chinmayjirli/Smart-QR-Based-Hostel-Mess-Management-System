import bcrypt from "bcryptjs";
import { PrismaClient, PlanType, Role } from "@prisma/client";
import { syncFinalized14DayMenu } from "../src/services/menu.service";
import { seedSampleRecipes } from "../src/services/recipe.service";

const prisma = new PrismaClient();

async function main() {
  const adminEmail = (process.env.ADMIN_SEED_EMAIL ?? "admin@example.edu").trim().toLowerCase();
  const adminName = (process.env.ADMIN_SEED_NAME ?? "Mess Administrator").trim();
  const adminPassword = process.env.ADMIN_SEED_PASSWORD ?? "ChangeMeStrongPass123!";

  if (process.env.NODE_ENV === "production" && !process.env.ADMIN_SEED_PASSWORD) {
    throw new Error("ADMIN_SEED_PASSWORD must be explicitly set when seeding production.");
  }

  const passwordHash = await bcrypt.hash(adminPassword, 12);

  const admin = await prisma.user.upsert({
    where: { email: adminEmail },
    update: {},
    create: {
      email: adminEmail,
      name: adminName,
      passwordHash,
      role: Role.ADMIN,
      isActive: true,
      emailVerifiedAt: new Date(),
    },
  });

  const defaultPlans: Array<{
    type: PlanType;
    name: string;
    durationDays: number;
    feePaise: number;
    graceDays: number;
  }> = [
    {
      type: PlanType.MONTHLY,
      name: "Monthly Mess Plan",
      durationDays: 30,
      feePaise: 300000, // ₹3,000.00
      graceDays: 5,
    },
    {
      type: PlanType.SEMESTER,
      name: "Semester Mess Plan",
      durationDays: 150,
      feePaise: 1400000, // ₹14,000.00
      graceDays: 5,
    },
    {
      type: PlanType.YEAR,
      name: "Annual Mess Plan",
      durationDays: 300,
      feePaise: 2600000, // ₹26,000.00
      graceDays: 5,
    },
  ];

  for (const plan of defaultPlans) {
    await prisma.plan.upsert({
      where: { type: plan.type },
      update: {},
      create: plan,
    });
  }

  await prisma.mealSetting.upsert({
    where: { effectiveFrom: "2026-01-01" },
    update: {},
    create: {
      effectiveFrom: "2026-01-01",
      breakfastStartMin: 450, // 7:30 AM
      breakfastEndMin: 630, // 10:30 AM
      lunchStartMin: 750, // 12:30 PM
      lunchEndMin: 900, // 3:00 PM
      dinnerStartMin: 1200, // 8:00 PM
      dinnerEndMin: 1290, // 9:30 PM
      cutoffMinutesBefore: 240, // 4 hours
      guestCutoffMinutesBefore: 120, // 2 hours
      maxGuestsPerHostPerMeal: 3,
      refundValuePaise: 4000, // ₹40.00
      guestMealFeePaise: 6000, // ₹60.00
      createdById: admin.id,
    },
  });

  const existingActiveTerm = await prisma.term.findFirst({ where: { isActive: true } });
  if (!existingActiveTerm) {
    await prisma.term.create({
      data: {
        name: "Academic Term 2026-27",
        startDate: "2026-08-01",
        endDate: "2026-12-31",
        isActive: true,
        createdById: admin.id,
      },
    });
  }

  await syncFinalized14DayMenu({ adminUserId: admin.id, clearWeeklyTemplates: true });
  await seedSampleRecipes(prisma);

  console.info(`Seed complete. Initial admin: ${admin.email}`);
}

main()
  .catch((err) => {
    console.error("Seed error:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
