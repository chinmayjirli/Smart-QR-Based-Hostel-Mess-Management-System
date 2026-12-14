import { ApprovalStatus, MealType, PaymentMode, PlanType, Role } from "@prisma/client";
import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db/prisma";
import { hashPassword } from "@/lib/security/crypto";
import { createFixedClock } from "@/lib/time/clock";
import { studentRepository } from "@/repositories/student.repository";
import { listMenuDishRecipeCoverage, saveRecipeCacheEdit } from "@/services/ai-helper.service";
import { approvePendingStudent } from "@/services/approval.service";
import { registerStudent, verifyRegistrationOtp } from "@/services/auth.service";
import {
  getResolvedMenuForRange,
  syncFinalized14DayMenu,
  upsertDailyMenu,
} from "@/services/menu.service";
import { getAdminNotificationSummary } from "@/services/notification.service";
import { generateReport, getAdminDashboardSummary } from "@/services/report.service";
import { seedDemoDataset } from "../../../prisma/demo-seed";
import { verifyDemoInvariants } from "../../../prisma/demo-verify";

async function resetTestDatabase() {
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
      "terms",
      "meal_settings",
      "subscriptions",
      "plans",
      "student_profiles",
      "users"
    RESTART IDENTITY CASCADE;
  `);
  await prisma.$executeRawUnsafe(`ALTER SEQUENCE "mess_id_seq" RESTART WITH 1;`);
}

describe("Phase 3 Demo Seed & 30-day Report Real-PG Integration", () => {
  beforeEach(async () => {
    await resetTestDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("seeds 50 demo students, passes all invariant checks, and computes accurate reports", async () => {
    const now = new Date("2026-12-04T07:00:00.000Z"); // 2026-12-04 12:30 IST
    const seeded = await seedDemoDataset(prisma, {
      now,
      env: { ...process.env, NODE_ENV: "test", DEMO_MODE: "true", DEMO_DATABASE: "true" },
    });

    expect(seeded.studentsSeeded).toBe(50);
    expect(seeded.photosGenerated).toBe(50);

    const studentCount = await prisma.studentProfile.count();
    expect(studentCount).toBe(50);

    const verifyReport = await verifyDemoInvariants(prisma, now, {
      ...process.env,
      NODE_ENV: "test",
      DEMO_MODE: "true",
    });
    const failedChecks = verifyReport.checks.filter((c) => !c.passed);
    expect(failedChecks).toEqual([]);
    expect(verifyReport.ok).toBe(true);

    // Re-running demo:seed should be idempotent without creating duplicate records
    const reseeded = await seedDemoDataset(prisma, {
      now,
      env: { ...process.env, NODE_ENV: "test", DEMO_MODE: "true", DEMO_DATABASE: "true" },
    });
    expect(reseeded.alreadySeeded).toBe(true);
    expect(await prisma.studentProfile.count()).toBe(50);

    const report12m = await generateReport({
      range: "12m",
      view: "meal",
      todayIst: "2026-12-04",
    });

    expect(report12m.dataAvailableDays).toBeGreaterThanOrEqual(30);
    expect(report12m.rows).toHaveLength(3);
    expect(report12m.totals.served).toBeGreaterThan(0);
    expect(report12m.totals.cancelled).toBeGreaterThan(0);
    expect(report12m.totals.guests).toBeGreaterThan(0);
    expect(report12m.insights.some((l) => l.includes("attendance"))).toBe(true);
  });

  it("places a live registration at the top of the 50-student pending queue, notifies admins, and approves as MESS-0046", async () => {
    const prevDemoMode = process.env.DEMO_MODE;
    process.env.DEMO_MODE = "true";

    try {
      const seedNow = new Date("2026-12-04T07:00:00.000Z"); // 2026-12-04 12:30 IST
      await seedDemoDataset(prisma, {
        now: seedNow,
        skipPhotos: true,
        env: { ...process.env, NODE_ENV: "test", DEMO_MODE: "true", DEMO_DATABASE: "true" },
      });

      const admin = await prisma.user.findFirstOrThrow({ where: { role: Role.ADMIN } });
      const beforeSummary = await getAdminDashboardSummary(seedNow);
      expect(beforeSummary.pendingApprovalsCount).toBe(10);
      expect(beforeSummary.totalStudentsCount).toBe(50);
      expect(beforeSummary.approvedStudentsCount).toBe(35);
      expect(beforeSummary.rejectedStudentsCount).toBe(5);

      const notifBefore = await getAdminNotificationSummary(admin.id);
      const liveNow = new Date("2026-12-04T07:05:00.000Z");
      const liveClock = createFixedClock(liveNow);
      const photoBuffer = await sharp({
        create: { width: 120, height: 120, channels: 3, background: { r: 29, g: 133, b: 95 } },
      })
        .png()
        .toBuffer();

      const reg = await registerStudent({
        name: "Guide Live Demo",
        usn: "2BA25CS902",
        roomNumber: "C-108",
        phone: "9876501234",
        email: "guide.live@students.example.com",
        password: "GuidePass123!",
        turnstileToken: "test-turnstile-token",
        photoBuffer,
        ipAddress: "127.0.0.1",
        clock: liveClock,
      });

      expect(reg.demoOtpCode).toMatch(/^\d{6}$/);

      await verifyRegistrationOtp({
        email: "guide.live@students.example.com",
        code: reg.demoOtpCode!,
        ipAddress: "127.0.0.1",
        clock: liveClock,
      });

      const pendingQueue = await studentRepository.listStudents({
        status: ApprovalStatus.PENDING,
      });
      expect(pendingQueue).toHaveLength(11);
      expect(pendingQueue[0]?.usn).toBe("2BA25CS902");
      expect(pendingQueue[0]?.user.name).toBe("Guide Live Demo");

      const notifAfter = await getAdminNotificationSummary(admin.id);
      expect(notifAfter.unreadCount).toBe(notifBefore.unreadCount + 1);
      expect(notifAfter.pendingApprovalsCount).toBe(11);
      expect(
        notifAfter.notifications.some(
          (n) => n.title === "New registration request" && n.body.includes("Guide Live Demo")
        )
      ).toBe(true);

      const duringSummary = await getAdminDashboardSummary(liveNow);
      expect(duringSummary.pendingApprovalsCount).toBe(11);

      const approveResult = await approvePendingStudent({
        profileId: reg.profileId,
        adminUserId: admin.id,
        planType: PlanType.MONTHLY,
        amountPaidPaise: 300000,
        paymentMode: PaymentMode.UPI,
        referenceNote: "Live walkthrough UPI",
        startDate: "2026-12-04",
        ipAddress: "127.0.0.1",
        clock: liveClock,
      });

      expect(approveResult.messId).toBe("MESS-0036");

      const afterSummary = await getAdminDashboardSummary(liveNow);
      expect(afterSummary.pendingApprovalsCount).toBe(10);
      // Breakfast at 12:30 IST is already locked, while upcoming Dinner (index 2) is unlocked and increments
      expect(afterSummary.todayCounts[2]?.eligibleCount).toBe(
        (beforeSummary.todayCounts[2]?.eligibleCount ?? 0) + 1
      );
    } finally {
      process.env.DEMO_MODE = prevDemoMode;
    }
  });

  it("syncs the finalized 14-day menu cleanly without legacy templates, resolves 4-week rotation, honors daily overrides, and reports recipe coverage", async () => {
    const admin = await prisma.user.create({
      data: {
        email: "menu.admin@example.edu",
        name: "Menu Admin",
        passwordHash: await hashPassword("MenuAdminPass123!"),
        role: Role.ADMIN,
        isActive: true,
        emailVerifiedAt: new Date(),
      },
    });
    await prisma.mealSetting.create({
      data: {
        effectiveFrom: "2026-01-01",
        breakfastStartMin: 450,
        breakfastEndMin: 630,
        lunchStartMin: 750,
        lunchEndMin: 900,
        dinnerStartMin: 1200,
        dinnerEndMin: 1290,
        cutoffMinutesBefore: 240,
        guestCutoffMinutesBefore: 120,
        maxGuestsPerHostPerMeal: 3,
        refundValuePaise: 4000,
        guestMealFeePaise: 6000,
        createdById: admin.id,
      },
    });

    // Simulate legacy weekly template rows left in DB prior to migration
    await prisma.menuTemplate.create({
      data: {
        dayOfWeek: 1,
        mealType: MealType.BREAKFAST,
        dishes: ["Jolada Rotti"],
        normalizedDishes: ["jolada rotti"],
        updatedById: admin.id,
      },
    });

    const synced = await syncFinalized14DayMenu({ adminUserId: admin.id });
    expect(synced.entryCount).toBe(42);
    expect(await prisma.menuTemplate.count()).toBe(0);
    expect(await prisma.menuCycle.count()).toBe(42);

    // Week 1 starts Monday 2026-12-07
    const fourWeeks = await getResolvedMenuForRange("2026-12-07", 28);
    expect(fourWeeks.days).toHaveLength(28);
    expect(fourWeeks.days[0]?.meals[0]?.dishes).toEqual(["Idli", "Sambar", "Coconut Chutney"]);
    expect(fourWeeks.days[5]?.meals[2]?.dishes).toEqual(["Vegetable Pulao", "Curd"]);
    expect(fourWeeks.days[13]?.meals[0]?.dishes).toEqual(["Vegetable Poha", "Banana"]);
    // Week 3 matches Week 1; Week 4 matches Week 2
    expect(fourWeeks.days[14]?.meals[0]?.dishes).toEqual(fourWeeks.days[0]?.meals[0]?.dishes);
    expect(fourWeeks.days[27]?.meals[0]?.dishes).toEqual(fourWeeks.days[13]?.meals[0]?.dishes);

    // Admin daily override takes precedence for 2026-12-07 Lunch without disturbing Week 3
    await upsertDailyMenu({
      adminUserId: admin.id,
      mealDate: "2026-12-07",
      mealType: MealType.LUNCH,
      dishes: ["Pongal", "Curd"],
      ipAddress: "127.0.0.1",
      clock: createFixedClock(new Date("2026-12-07T01:00:00.000Z")),
    });
    const afterOverride = await getResolvedMenuForRange("2026-12-07", 21);
    expect(afterOverride.days[0]?.meals[1]?.source).toBe("DAILY");
    expect(afterOverride.days[0]?.meals[1]?.dishes).toEqual(["Pongal", "Curd"]);
    expect(afterOverride.days[14]?.meals[1]?.source).toBe("CYCLE");
    expect(afterOverride.days[14]?.meals[1]?.dishes).toContain("Chapati");

    // Recipe coverage reflects missing vs cached without inventing values
    const beforeCoverage = await listMenuDishRecipeCoverage();
    expect(beforeCoverage.every((d) => d.status === "MISSING")).toBe(true);
    await saveRecipeCacheEdit({
      adminUserId: admin.id,
      dishName: "Chapati",
      ingredients: [{ name: "Whole wheat flour", quantityPerServing: 70, unit: "g" }],
      studentCount: 100,
      ipAddress: "127.0.0.1",
    });
    const afterCoverage = await listMenuDishRecipeCoverage();
    expect(afterCoverage.find((d) => d.normalizedDishName === "chapati")?.status).toBe("CACHED");
    expect(afterCoverage.find((d) => d.normalizedDishName === "sambar")?.status).toBe("MISSING");
  });
});
