import { ApprovalStatus, MealType, PaymentMode, PlanType, RecipeStatus, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { calculateAuthoritativeMealIngredients } from "@/lib/ai/ingredient-calculator";
import { prisma } from "@/lib/db/prisma";
import { encryptPhone, hashPassword } from "@/lib/security/crypto";
import { istDateTimeToUtcDate } from "@/lib/time/ist";
import { cancelMealsForStudent, closeMealForAll } from "@/services/cancellation.service";
import { prebookGuestsForStudent } from "@/services/guest.service";
import { syncFinalized14DayMenu } from "@/services/menu.service";
import {
  approveRecipe,
  seedSampleRecipes,
  updateRecipe,
} from "@/services/recipe.service";

async function resetDb() {
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      "recipe_versions",
      "recipe_ingredients",
      "recipes",
      "recipes_cache",
      "guests",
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
  await prisma.$executeRawUnsafe(`ALTER SEQUENCE "mess_id_seq" RESTART WITH 1;`);
}

describe("Authoritative Ingredient Calculator Integration (Phase 3)", () => {
  beforeEach(async () => {
    await resetDb();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("integrates real counts (excluding cancellations, keeping guests), respects recipe versions, and zeroes closed meals", async () => {
    const pwHash = await hashPassword("Pass1234!");
    const admin = await prisma.user.create({
      data: {
        email: "admin-calc@test.edu",
        name: "Admin Calc",
        passwordHash: pwHash,
        role: Role.ADMIN,
        isActive: true,
        emailVerifiedAt: new Date(),
      },
    });

    const monthlyPlan = await prisma.plan.create({
      data: {
        type: PlanType.MONTHLY,
        name: "Monthly",
        durationDays: 30,
        feePaise: 300000,
        graceDays: 5,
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

    await syncFinalized14DayMenu({ adminUserId: admin.id, clearWeeklyTemplates: true });
    await seedSampleRecipes(prisma);

    // Create 3 approved students with active plans covering 2026-12-20
    const mealDate = "2026-12-20"; // Sunday -> Week 2 Sunday Lunch has Bisibele Bath, Chapati, Boondi Raita, Sweet
    const studentUsers: string[] = [];
    for (let i = 1; i <= 3; i++) {
      const user = await prisma.user.create({
        data: {
          email: `stu${i}@test.edu`,
          name: `Student ${i}`,
          passwordHash: pwHash,
          role: Role.STUDENT,
          isActive: true,
          emailVerifiedAt: new Date(),
        },
      });
      const profile = await prisma.studentProfile.create({
        data: {
          userId: user.id,
          usn: `2BA24CS00${i}`,
          messId: `MESS-000${i}`,
          roomNumber: `A-10${i}`,
          phoneEncrypted: encryptPhone(`900000000${i}`),
          photoThumbPath: `students/${i}/t.webp`,
          photoFullPath: `students/${i}/f.webp`,
          approvalStatus: ApprovalStatus.APPROVED,
          consentAcceptedAt: new Date(),
        },
      });
      await prisma.subscription.create({
        data: {
          studentId: profile.id,
          planId: monthlyPlan.id,
          planType: PlanType.MONTHLY,
          amountPaidPaise: 300000,
          paymentMode: PaymentMode.UPI,
          startDate: "2026-12-01",
          endDate: "2026-12-31",
          graceDays: 5,
          approvedById: admin.id,
        },
      });
      studentUsers.push(user.id);
    }

    // Before cutoff (e.g., 2026-12-20 06:00 IST, cutoff for Lunch 12:30 is 08:30 IST):
    const beforeCutoff = istDateTimeToUtcDate(mealDate, 360);

    // Student 1 cancels lunch; Student 2 books 1 guest -> expected count = 3 - 1 + 1 = 3
    await cancelMealsForStudent({
      userId: studentUsers[0]!,
      dates: [mealDate],
      meals: [MealType.LUNCH],
      ipAddress: "127.0.0.1",
      now: beforeCutoff,
    });
    await prebookGuestsForStudent({
      userId: studentUsers[1]!,
      mealDate,
      mealType: MealType.LUNCH,
      guestCount: 1,
      paymentMode: PaymentMode.UPI,
      ipAddress: "127.0.0.1",
      now: beforeCutoff,
    });

    // Initially all seeded recipes are SAMPLE_UNVERIFIED -> 0 calculations, 4 unapproved
    const beforeApprove = await calculateAuthoritativeMealIngredients({
      mealDate,
      mealType: MealType.LUNCH,
      now: beforeCutoff,
    });
    expect(beforeApprove.mealCountUsed).toBe(3);
    expect(beforeApprove.calculations).toHaveLength(0);
    expect(beforeApprove.unapprovedRecipes.length).toBeGreaterThanOrEqual(4);
    expect(
      beforeApprove.unapprovedRecipes.every((r) => r.status === RecipeStatus.SAMPLE_UNVERIFIED)
    ).toBe(true);

    // Approve Chapati recipe (sample baseline -> version 2 APPROVED)
    const chapati = await prisma.recipe.findUniqueOrThrow({
      where: { normalizedDishName: "chapati" },
    });
    await approveRecipe({
      id: chapati.id,
      actorId: admin.id,
      actorRole: Role.ADMIN,
      ipAddress: "127.0.0.1",
      now: beforeCutoff,
    });

    const withApprovedChapati = await calculateAuthoritativeMealIngredients({
      mealDate,
      mealType: MealType.LUNCH,
      now: beforeCutoff,
    });
    expect(withApprovedChapati.mealCountUsed).toBe(3);
    expect(withApprovedChapati.calculations).toHaveLength(1);
    expect(withApprovedChapati.calculations[0]?.recipeVersion).toBe(2);
    expect(withApprovedChapati.calculations[0]?.ingredients[0]).toMatchObject({
      name: "Whole Wheat Flour (Atta)",
      quantityPerServing: 70,
      totalQuantity: 210,
      unit: "g",
    });

    // Update Chapati recipe -> reverts to DRAFT (version 3) and must be excluded until re-approved
    await updateRecipe({
      id: chapati.id,
      actorId: admin.id,
      actorRole: Role.ADMIN,
      ipAddress: "127.0.0.1",
      ingredients: [
        { name: "Whole Wheat Flour (Atta)", quantityPerServing: 75, unit: "g" },
      ],
    });
    const whileDraft = await calculateAuthoritativeMealIngredients({
      mealDate,
      mealType: MealType.LUNCH,
      now: beforeCutoff,
    });
    expect(whileDraft.calculations).toHaveLength(0);
    expect(whileDraft.unapprovedRecipes.some((r) => r.status === RecipeStatus.DRAFT)).toBe(true);

    // Re-approve -> version 4 APPROVED with updated 75g * 3 = 225g
    await approveRecipe({
      id: chapati.id,
      actorId: admin.id,
      actorRole: Role.ADMIN,
      ipAddress: "127.0.0.1",
      now: beforeCutoff,
    });
    const afterReapprove = await calculateAuthoritativeMealIngredients({
      mealDate,
      mealType: MealType.LUNCH,
      now: beforeCutoff,
    });
    expect(afterReapprove.calculations[0]?.recipeVersion).toBe(4);
    expect(afterReapprove.calculations[0]?.ingredients[0]?.totalQuantity).toBe(225);

    // Close Lunch on 2026-12-20 -> preparation demand MUST become 0 even with bookings present!
    await closeMealForAll({
      adminUserId: admin.id,
      mealDate,
      mealType: MealType.LUNCH,
      reason: "Campus Power Shutoff",
      ipAddress: "127.0.0.1",
      now: beforeCutoff,
    });

    const whenClosed = await calculateAuthoritativeMealIngredients({
      mealDate,
      mealType: MealType.LUNCH,
      now: beforeCutoff,
    });
    expect(whenClosed.isMealClosed).toBe(true);
    expect(whenClosed.closedReason).toBe("Campus Power Shutoff");
    expect(whenClosed.mealCountUsed).toBe(0);
    expect(whenClosed.calculations).toHaveLength(0);

    // Even when specifying explicit dishNames for a closed meal, demand stays strictly 0
    const whenClosedWithDish = await calculateAuthoritativeMealIngredients({
      mealDate,
      mealType: MealType.LUNCH,
      dishNames: ["Chapati"],
      now: beforeCutoff,
    });
    expect(whenClosedWithDish.isMealClosed).toBe(true);
    expect(whenClosedWithDish.mealCountUsed).toBe(0);
    expect(whenClosedWithDish.calculations[0]?.ingredients[0]?.displayTotal).toBe("0 g");
  });
});
