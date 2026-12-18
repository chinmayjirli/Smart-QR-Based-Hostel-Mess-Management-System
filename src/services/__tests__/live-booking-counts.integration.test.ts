import {
  ApprovalStatus,
  MealType,
  PaymentMode,
  PlanType,
  QrPassStatus,
  RecipeStatus,
  Role,
  SubscriptionStatus,
} from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { calculateAuthoritativeMealIngredients } from "@/lib/ai/ingredient-calculator";
import { prisma } from "@/lib/db/prisma";
import { encryptPhone, hashPassword } from "@/lib/security/crypto";
import { istDateTimeToUtcDate } from "@/lib/time/ist";
import { cancelMealsForStudent, uncancelMealForStudent } from "@/services/cancellation.service";
import { getMealCountsAndEnsureSnapshot } from "@/services/counts.service";

async function resetLiveCountDb() {
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      "realtime_events",
      "meal_waste_logs",
      "ai_recommendations",
      "recipe_versions",
      "recipe_ingredients",
      "recipes",
      "guests",
      "qr_passes",
      "meal_snapshots",
      "cancellations",
      "menu_history",
      "menu_cycles",
      "menu_templates",
      "menu_items",
      "meal_settings",
      "subscriptions",
      "plans",
      "student_profiles",
      "users"
    RESTART IDENTITY CASCADE;
  `);
}

describe("Live Student Meal-Booking Count & Ingredient Scaling (Real PostgreSQL)", () => {
  const mealDate = "2026-12-20";
  const nowBeforeCutoff = istDateTimeToUtcDate(mealDate, 60); // 01:00 AM IST, before Lunch cutoff (08:30 AM IST)
  let adminId = "";
  let planId = "";

  beforeEach(async () => {
    await resetLiveCountDb();
    const pwHash = await hashPassword("DemoPass123!");

    const admin = await prisma.user.create({
      data: {
        email: "admin-counts@example.edu",
        name: "Mess Admin",
        passwordHash: pwHash,
        role: Role.ADMIN,
        isActive: true,
      },
    });
    adminId = admin.id;

    const plan = await prisma.plan.create({
      data: {
        type: PlanType.MONTHLY,
        name: "Monthly Plan",
        durationDays: 30,
        feePaise: 320000,
        graceDays: 5,
        isActive: true,
      },
    });
    planId = plan.id;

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
        createdById: adminId,
      },
    });

    await prisma.menuItem.create({
      data: {
        mealDate,
        mealType: MealType.LUNCH,
        dishes: ["Rice", "Chapati", "Sambar"],
        normalizedDishes: ["rice", "chapati", "sambar"],
        updatedById: adminId,
      },
    });

    await prisma.recipe.create({
      data: {
        normalizedDishName: "rice",
        displayName: "Rice",
        mealCategory: MealType.LUNCH,
        isVegetarian: true,
        status: RecipeStatus.APPROVED,
        version: 1,
        approvedById: adminId,
        approvedAt: new Date(),
        ingredients: {
          create: [
            {
              name: "Sona Masoori Rice",
              normalizedName: "sona masoori rice",
              quantityPerServing: 120,
              unit: "g",
              sortOrder: 0,
            },
          ],
        },
      },
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function createStudentWithPlan(opts: {
    email: string;
    usn: string;
    messId?: string | null;
    approvalStatus: ApprovalStatus;
    withActiveSub?: boolean;
    duplicateSub?: boolean;
  }) {
    const pwHash = await hashPassword("StudentPass123!");
    const user = await prisma.user.create({
      data: {
        email: opts.email,
        name: opts.email.split("@")[0] ?? "Student",
        passwordHash: pwHash,
        role: Role.STUDENT,
        isActive: true,
      },
    });
    const profile = await prisma.studentProfile.create({
      data: {
        userId: user.id,
        usn: opts.usn,
        messId: opts.messId ?? null,
        roomNumber: "A-101",
        phoneEncrypted: encryptPhone("9876543210"),
        photoThumbPath: "thumb.webp",
        photoFullPath: "full.webp",
        approvalStatus: opts.approvalStatus,
        consentAcceptedAt: new Date(),
      },
    });
    if (opts.withActiveSub) {
      await prisma.subscription.create({
        data: {
          studentId: profile.id,
          planId,
          planType: PlanType.MONTHLY,
          amountPaidPaise: 320000,
          paymentMode: PaymentMode.UPI,
          startDate: "2026-12-01",
          endDate: "2026-12-30",
          graceDays: 5,
          status: SubscriptionStatus.ACTIVE,
          approvedById: adminId,
        },
      });
      if (opts.duplicateSub) {
        await prisma.subscription.create({
          data: {
            studentId: profile.id,
            planId,
            planType: PlanType.MONTHLY,
            amountPaidPaise: 320000,
            paymentMode: PaymentMode.UPI,
            startDate: "2026-12-01",
            endDate: "2026-12-30",
            graceDays: 5,
            status: SubscriptionStatus.ACTIVE,
            approvedById: adminId,
          },
        });
      }
    }
    return { user, profile };
  }

  it("handles zero bookings honestly, scales live with bookings/cancellations/uncancellations, prevents duplicates, and ignores QR scans", async () => {
    // 1. Confirm zero eligible bookings evaluates cleanly to 0 without estimation
    const zeroCalc = await calculateAuthoritativeMealIngredients({
      mealDate,
      mealType: MealType.LUNCH,
      now: nowBeforeCutoff,
    });
    expect(zeroCalc.mealCountUsed).toBe(0);
    expect(zeroCalc.calculations[0]?.ingredients[0]?.totalQuantity).toBe(0);

    // 2. Add 2 approved students (one with duplicate active subs to verify dedupe) + 1 pending student (excluded)
    const s1 = await createStudentWithPlan({
      email: "s1@example.com",
      usn: "1MS24CS001",
      messId: "MESS-0001",
      approvalStatus: ApprovalStatus.APPROVED,
      withActiveSub: true,
      duplicateSub: true,
    });
    const s2 = await createStudentWithPlan({
      email: "s2@example.com",
      usn: "1MS24CS002",
      messId: "MESS-0002",
      approvalStatus: ApprovalStatus.APPROVED,
      withActiveSub: true,
    });
    const pendingStudent = await createStudentWithPlan({
      email: "s3@example.com",
      usn: "1MS24CS003",
      approvalStatus: ApprovalStatus.PENDING,
      withActiveSub: true,
    });

    // Even if an ineligible/pending student somehow has a stale cancellation, it must not skew eligible counts
    await prisma.cancellation.create({
      data: {
        studentId: pendingStudent.profile.id,
        mealDate,
        mealType: MealType.LUNCH,
        refundPaise: 4000,
      },
    });

    const afterBookings = await calculateAuthoritativeMealIngredients({
      mealDate,
      mealType: MealType.LUNCH,
      now: nowBeforeCutoff,
    });
    expect(afterBookings.authoritativeCounts.eligibleCount).toBe(2);
    expect(afterBookings.authoritativeCounts.cancelledCount).toBe(0);
    expect(afterBookings.mealCountUsed).toBe(2);
    // 2 * 120g = 240g Rice
    expect(afterBookings.calculations[0]?.ingredients[0]?.displayTotal).toBe("240 g");

    // 3. Adding a QR Pass (ISSUED or SERVED) must NOT change prep demand / future expected bookings
    await prisma.qrPass.create({
      data: {
        studentId: s1.profile.id,
        mealDate,
        mealType: MealType.LUNCH,
        code: "MM-LUNCH-TEST1",
        secret: "sec-1",
        status: QrPassStatus.SERVED,
        servedAt: nowBeforeCutoff,
        servedById: adminId,
      },
    });
    const afterQr = await getMealCountsAndEnsureSnapshot(mealDate, MealType.LUNCH, nowBeforeCutoff);
    expect(afterQr.prepCount).toBe(2);

    // 4. Student s1 cancels Lunch -> count drops to 1 and ingredient quantity halves (120 g)
    await cancelMealsForStudent({
      userId: s1.user.id,
      dates: [mealDate],
      meals: [MealType.LUNCH],
      ipAddress: "127.0.0.1",
      now: nowBeforeCutoff,
    });
    const afterCancel = await calculateAuthoritativeMealIngredients({
      mealDate,
      mealType: MealType.LUNCH,
      now: nowBeforeCutoff,
    });
    expect(afterCancel.authoritativeCounts.cancelledCount).toBe(1);
    expect(afterCancel.mealCountUsed).toBe(1);
    expect(afterCancel.calculations[0]?.ingredients[0]?.displayTotal).toBe("120 g");

    // 5. Un-cancel restores count to 2; adding 1 prebooked guest increases live count to 3 (360 g)
    await uncancelMealForStudent({
      userId: s1.user.id,
      mealDate,
      mealType: MealType.LUNCH,
      now: nowBeforeCutoff,
    });
    await prisma.guest.create({
      data: {
        hostStudentId: s2.profile.id,
        mealDate,
        mealType: MealType.LUNCH,
        guestCount: 1,
        amountPaise: 6000,
        paymentMode: PaymentMode.UPI,
        isWalkIn: false,
        qrCodes: ["GUEST-QR-1"],
        recordedById: s2.user.id,
      },
    });

    const afterUncancelAndGuest = await calculateAuthoritativeMealIngredients({
      mealDate,
      mealType: MealType.LUNCH,
      now: nowBeforeCutoff,
    });
    expect(afterUncancelAndGuest.mealCountUsed).toBe(3);
    expect(afterUncancelAndGuest.calculations[0]?.ingredients[0]?.displayTotal).toBe("360 g");
  });
});
