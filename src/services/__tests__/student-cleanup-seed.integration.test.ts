import { ApprovalStatus, MealType, PaymentMode, PlanType, RecipeStatus, Role } from "@prisma/client";
import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db/prisma";
import { ConflictError, ForbiddenError } from "@/lib/errors";
import { hashPassword } from "@/lib/security/crypto";
import { createFixedClock } from "@/lib/time/clock";
import { approvePendingStudent } from "@/services/approval.service";
import { loginWithPassword, registerStudent, verifyLoginOtp } from "@/services/auth.service";
import { getFinalizedMenuDishesForRecipeCoverage } from "@/lib/menu/finalized-menu";
import { calculateAuthoritativeMealIngredients } from "@/lib/ai/ingredient-calculator";
import { formatPlannerIngredientQuantity } from "@/lib/recipes/unit-conversion";
import { getResolvedMenuForRange, syncFinalized14DayMenu, upsertDailyMenu } from "@/services/menu.service";
import { issueOrGetStudentQrPass, scanQrPass } from "@/services/qr.service";
import { getAdminDashboardSummary } from "@/services/report.service";
import { cleanupStudentData } from "../../../prisma/cleanup-students";
import { DEMO_STUDENTS } from "../../../prisma/demo-data";
import { seedDemoDataset } from "../../../prisma/demo-seed";

async function resetWholeTestDb() {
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
      "recipe_versions",
      "recipe_ingredients",
      "recipes",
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

async function makeDummyPhotoBuffer() {
  return sharp({
    create: { width: 120, height: 120, channels: 3, background: { r: 22, g: 110, b: 92 } },
  })
    .png()
    .toBuffer();
}

describe("Student Data Cleanup & Fresh 50-Student Seed Integration", () => {
  const demoEnv = {
    ...process.env,
    NODE_ENV: "test",
    DEMO_MODE: "true",
    DEMO_DATABASE: "true",
    ADMIN_SEED_EMAIL: "head.admin@staff.example.com",
    ADMIN_SEED_PASSWORD: "AdminPreservePass123!",
    ADMIN_SEED_NAME: "Head Admin",
  };

  beforeEach(async () => {
    await resetWholeTestDb();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("refuses cleanup without explicit confirmation or in production", async () => {
    await expect(
      cleanupStudentData(prisma, { confirm: false, env: demoEnv })
    ).rejects.toThrow(/explicit confirmation required/i);

    await expect(
      cleanupStudentData(prisma, {
        confirm: true,
        env: { ...demoEnv, NODE_ENV: "production" },
      })
    ).rejects.toThrow(/NODE_ENV=production/i);
  });

  it("cleans old student data while preserving admins, menu, overrides, plans, and settings, then seeds 35/10/5 fictional students cleanly", async () => {
    const admin = await prisma.user.create({
      data: {
        email: demoEnv.ADMIN_SEED_EMAIL,
        name: demoEnv.ADMIN_SEED_NAME,
        passwordHash: await hashPassword(demoEnv.ADMIN_SEED_PASSWORD),
        role: Role.ADMIN,
        isActive: true,
        emailVerifiedAt: new Date("2026-12-01T00:00:00.000Z"),
      },
    });

    await prisma.plan.createMany({
      data: [
        { type: PlanType.MONTHLY, name: "Custom Monthly", durationDays: 30, feePaise: 320000, graceDays: 5 },
        { type: PlanType.SEMESTER, name: "Custom Semester", durationDays: 150, feePaise: 1450000, graceDays: 5 },
        { type: PlanType.YEAR, name: "Custom Annual", durationDays: 300, feePaise: 2700000, graceDays: 5 },
      ],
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
        refundValuePaise: 4500,
        guestMealFeePaise: 6500,
        createdById: admin.id,
      },
    });

    await syncFinalized14DayMenu({ adminUserId: admin.id });
    await upsertDailyMenu({
      mealDate: "2026-12-25",
      mealType: MealType.LUNCH,
      dishes: ["Festival Pulao", "Paneer Kurma", "Sweet"],
      adminUserId: admin.id,
      ipAddress: "127.0.0.1",
    });

    // Seed old legacy student directly before cleanup
    const photo = await makeDummyPhotoBuffer();
    const oldStudent = await registerStudent(
      {
        name: "Legacy Student",
        usn: "2BA22CS999",
        roomNumber: "A-101",
        phone: "9999988888",
        email: "legacy.student@students.example.com",
        password: "OldStudentPass123!",
        turnstileToken: "test-token",
        photoBuffer: photo,
        ipAddress: "127.0.0.1",
      },
      { turnstile: { verify: async () => true } }
    );
    await prisma.user.update({
      where: { id: oldStudent.userId },
      data: { emailVerifiedAt: new Date("2026-12-01T00:00:00.000Z") },
    });
    await approvePendingStudent({
      profileId: oldStudent.profileId,
      adminUserId: admin.id,
      planType: PlanType.MONTHLY,
      amountPaidPaise: 320000,
      paymentMode: PaymentMode.CASH,
      startDate: "2026-12-01",
      ipAddress: "127.0.0.1",
    });

    // Perform confirmed student-only cleanup
    const cleanup = await cleanupStudentData(prisma, { confirm: true, env: demoEnv });
    expect(cleanup.removed.studentUsers).toBe(1);
    expect(cleanup.removed.studentProfiles).toBe(1);
    expect(cleanup.removed.subscriptions).toBe(1);
    expect(await prisma.studentProfile.count()).toBe(0);
    expect(await prisma.user.count({ where: { role: Role.STUDENT } })).toBe(0);

    // Admin, plans, settings, finalized 14-day menu, and daily override must remain untouched
    expect(await prisma.user.count({ where: { role: Role.ADMIN } })).toBe(1);
    const preservedMonthly = await prisma.plan.findUniqueOrThrow({ where: { type: PlanType.MONTHLY } });
    expect(preservedMonthly.feePaise).toBe(320000);
    const preservedSetting = await prisma.mealSetting.findFirstOrThrow({ orderBy: { effectiveFrom: "desc" } });
    expect(preservedSetting.refundValuePaise).toBe(4500);
    expect(await prisma.menuCycle.count()).toBe(42);
    const preservedOverride = await prisma.menuItem.findUniqueOrThrow({
      where: { mealDate_mealType: { mealDate: "2026-12-25", mealType: MealType.LUNCH } },
    });
    expect(preservedOverride.dishes).toEqual(["Festival Pulao", "Paneer Kurma", "Sweet"]);

    // Seed fresh 50 fictional students cleanly
    const seedNow = new Date("2026-12-04T07:00:00.000Z"); // 12:30 IST (Lunch window)
    const seeded = await seedDemoDataset(prisma, { now: seedNow, skipPhotos: true, env: demoEnv });
    expect(seeded.alreadySeeded).toBe(false);
    expect(seeded.studentsSeeded).toBe(50);

    // Simulate legacy pre-recipe state: remove recipes and verify re-running seedDemoDataset populates & approves all 63 dishes including Potato Fry
    await prisma.recipe.deleteMany({});
    const secondSeed = await seedDemoDataset(prisma, { now: seedNow, skipPhotos: true, env: demoEnv });
    expect(secondSeed.alreadySeeded).toBe(true);
    expect(await prisma.studentProfile.count()).toBe(50);

    const finalizedCoverage = getFinalizedMenuDishesForRecipeCoverage();
    const approvedRecipes = await prisma.recipe.findMany({
      where: { status: RecipeStatus.APPROVED },
    });
    expect(approvedRecipes.length).toBe(finalizedCoverage.length);

    const potatoFryCalc = await calculateAuthoritativeMealIngredients({
      mealDate: "2026-12-18",
      mealType: MealType.LUNCH,
      dishNames: ["Potato Fry"],
      now: new Date("2026-12-18T01:00:00.000Z"),
    });
    expect(potatoFryCalc.missingRecipes).toHaveLength(0);
    expect(potatoFryCalc.unapprovedRecipes).toHaveLength(0);
    expect(potatoFryCalc.calculations).toHaveLength(1);
    expect(potatoFryCalc.calculations[0]?.recipeName).toBe("Potato Fry");
    const potatoLine = potatoFryCalc.calculations[0]!.ingredients.find(
      (i) => i.normalizedName === "potato"
    )!;
    const displayKg = formatPlannerIngredientQuantity({
      rawQuantity: potatoLine.rawTotalQuantity,
      sourceUnit: potatoLine.perServingUnit,
    });
    expect(displayKg.unit).toBe("kg");
    expect(displayKg.displayText).toMatch(/^\d+\.\d{2} kg$/);

    // Check status distribution & dashboard counts
    const summary = await getAdminDashboardSummary(seedNow);
    expect(summary.totalStudentsCount).toBe(50);
    expect(summary.approvedStudentsCount).toBe(35);
    expect(summary.pendingApprovalsCount).toBe(10);
    expect(summary.rejectedStudentsCount).toBe(5);
    expect(summary.suspendedStudentsCount).toBe(0);

    // Custom admin plan fees & menu still preserved after seed
    expect((await prisma.plan.findUniqueOrThrow({ where: { type: PlanType.MONTHLY } })).feePaise).toBe(320000);
    const range = await getResolvedMenuForRange("2026-12-25", 1);
    expect(range.days[0]?.meals[1]?.dishes).toEqual(["Festival Pulao", "Paneer Kurma", "Sweet"]);
  });

  it("rejects duplicate USNs/emails and verifies admin login, approved login/QR scan, pending approval, and rejected restrictions", async () => {
    const prevDemo = process.env.DEMO_MODE;
    process.env.DEMO_MODE = "true";
    try {
      const admin = await prisma.user.create({
        data: {
          email: demoEnv.ADMIN_SEED_EMAIL,
          name: demoEnv.ADMIN_SEED_NAME,
          passwordHash: await hashPassword(demoEnv.ADMIN_SEED_PASSWORD),
          role: Role.ADMIN,
          isActive: true,
          emailVerifiedAt: new Date("2026-12-01T00:00:00.000Z"),
        },
      });

      const seedNow = new Date("2026-12-04T07:00:00.000Z"); // 2026-12-04 12:30 IST (Lunch window)
      await seedDemoDataset(prisma, { now: seedNow, skipPhotos: true, env: demoEnv });
      const photo = await makeDummyPhotoBuffer();

      // 1. Duplicate USN rejected
      await expect(
        registerStudent(
          {
            name: "Duplicate Usn",
            usn: DEMO_STUDENTS[0]!.usn,
            roomNumber: "B-202",
            phone: "9888877771",
            email: "unique.new.person@example.com",
            password: "ValidPassword123!",
            turnstileToken: "test-token",
            photoBuffer: photo,
            ipAddress: "127.0.0.2",
            clock: createFixedClock(seedNow),
          },
          { turnstile: { verify: async () => true } }
        )
      ).rejects.toThrow(ConflictError);

      // 2. Duplicate Email rejected (generic anti-enumeration error)
      await expect(
        registerStudent(
          {
            name: "Duplicate Email",
            usn: "2BA25CS950",
            roomNumber: "B-203",
            phone: "9888877772",
            email: DEMO_STUDENTS[0]!.email,
            password: "ValidPassword123!",
            turnstileToken: "test-token",
            photoBuffer: photo,
            ipAddress: "127.0.0.3",
            clock: createFixedClock(seedNow),
          },
          { turnstile: { verify: async () => true } }
        )
      ).rejects.toMatchObject({ code: "REGISTRATION_UNAVAILABLE" });
      expect(await prisma.studentProfile.count()).toBe(50);

      // 3. Admin login still works with OTP challenge
      const adminChallenge = await loginWithPassword({
        email: demoEnv.ADMIN_SEED_EMAIL,
        password: demoEnv.ADMIN_SEED_PASSWORD,
        trustedDeviceCookie: null,
        ipAddress: "127.0.0.4",
        now: seedNow,
      });
      expect(adminChallenge.requiresOtp).toBe(true);
      const otpRow = await prisma.otpCode.findFirstOrThrow({
        where: { email: demoEnv.ADMIN_SEED_EMAIL },
        orderBy: { createdAt: "desc" },
      });
      expect(otpRow).toBeTruthy();

      // 4. Approved student login + QR pass issuance + scan VALID & ALREADY_SERVED
      const approvedSpec = DEMO_STUDENTS[0]!; // Aarav Patil, MESS-0001
      const approvedLogin = await loginWithPassword({
        email: approvedSpec.email,
        password: "DemoStudent123!",
        trustedDeviceCookie: null,
        ipAddress: "127.0.0.5",
        now: seedNow,
      });
      expect(approvedLogin.requiresOtp).toBe(true);
      expect(approvedLogin.requiresOtp && approvedLogin.demoOtpCode).toBeTruthy();
      if (approvedLogin.requiresOtp && approvedLogin.demoOtpCode) {
        const verified = await verifyLoginOtp({
          challengeToken: approvedLogin.challengeToken,
          code: approvedLogin.demoOtpCode,
          rememberDevice: true,
          userAgent: "vitest",
          ipAddress: "127.0.0.5",
          now: seedNow,
        });
        expect(verified.role).toBe(Role.STUDENT);
        expect(verified.approvalStatus).toBe(ApprovalStatus.APPROVED);
      }

      const approvedUser = await prisma.user.findUniqueOrThrow({
        where: { email: approvedSpec.email },
        include: { studentProfile: true },
      });
      // Clear any seeded cancellation/pass on today's lunch for this deterministic test cell
      await prisma.cancellation.deleteMany({
        where: {
          studentId: approvedUser.studentProfile!.id,
          mealDate: "2026-12-04",
          mealType: MealType.LUNCH,
        },
      });
      await prisma.qrPass.deleteMany({
        where: {
          studentId: approvedUser.studentProfile!.id,
          mealDate: "2026-12-04",
          mealType: MealType.LUNCH,
        },
      });
      const passInfo = await issueOrGetStudentQrPass({
        userId: approvedUser.id,
        mealDate: "2026-12-04",
        mealType: MealType.LUNCH,
        now: seedNow,
      });
      const rotatingToken = passInfo.rotatingToken;
      const scan1 = await scanQrPass({
        adminUserId: admin.id,
        token: rotatingToken,
        ipAddress: "127.0.0.6",
        now: seedNow,
      });
      expect(scan1.verdict).toBe("VALID");
      const scan2 = await scanQrPass({
        adminUserId: admin.id,
        token: rotatingToken,
        ipAddress: "127.0.0.6",
        now: seedNow,
      });
      expect(scan2.verdict).toBe("ALREADY_SERVED");

      // 5. Pending student follows approval workflow -> gets MESS-0036
      const pendingSpec = DEMO_STUDENTS.find((s) => s.bucket === "PENDING_RECENT")!;
      const pendingUser = await prisma.user.findUniqueOrThrow({
        where: { email: pendingSpec.email },
        include: { studentProfile: true },
      });
      await expect(
        issueOrGetStudentQrPass({
          userId: pendingUser.id,
          mealDate: "2026-12-04",
          mealType: MealType.LUNCH,
          now: seedNow,
        })
      ).rejects.toThrow(ForbiddenError);

      const approvedNext = await approvePendingStudent({
        profileId: pendingUser.studentProfile!.id,
        adminUserId: admin.id,
        planType: PlanType.MONTHLY,
        amountPaidPaise: 300000,
        paymentMode: PaymentMode.UPI,
        startDate: "2026-12-04",
        ipAddress: "127.0.0.6",
        now: seedNow,
      });
      expect(approvedNext.messId).toBe("MESS-0036");

      // 6. Rejected student blocked from protected QR issuance
      const rejectedSpec = DEMO_STUDENTS.find((s) => s.bucket === "REJECTED")!;
      const rejectedUser = await prisma.user.findUniqueOrThrow({
        where: { email: rejectedSpec.email },
      });
      await expect(
        issueOrGetStudentQrPass({
          userId: rejectedUser.id,
          mealDate: "2026-12-04",
          mealType: MealType.LUNCH,
          now: seedNow,
        })
      ).rejects.toThrow(ForbiddenError);

      // 7. Expired student blocked by subscription rules
      const expiredSpec = DEMO_STUDENTS.find((s) => s.bucket === "EXPIRED")!;
      const expiredUser = await prisma.user.findUniqueOrThrow({
        where: { email: expiredSpec.email },
      });
      await expect(
        issueOrGetStudentQrPass({
          userId: expiredUser.id,
          mealDate: "2026-12-04",
          mealType: MealType.LUNCH,
          now: seedNow,
        })
      ).rejects.toThrow(ForbiddenError);
    } finally {
      process.env.DEMO_MODE = prevDemo;
    }
  });
});
