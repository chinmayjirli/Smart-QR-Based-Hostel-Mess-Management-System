import {
  ApprovalStatus,
  MealType,
  PaymentMode,
  PlanType,
  RecommendationStatus,
  Role,
} from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiProvider } from "@/lib/ai/provider";
import { prisma } from "@/lib/db/prisma";
import { encryptPhone, hashPassword } from "@/lib/security/crypto";
import { istDateTimeToUtcDate } from "@/lib/time/ist";
import {
  applyApprovedRecommendation,
  generateMealRecommendation,
  reviewRecommendation,
} from "@/services/ai-recommendation.service";
import { cancelMealsForStudent } from "@/services/cancellation.service";
import { getResolvedMenuForRange, syncFinalized14DayMenu } from "@/services/menu.service";
import { approveRecipe, seedSampleRecipes } from "@/services/recipe.service";

async function resetDb() {
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      "ai_recommendations",
      "recipe_versions",
      "recipe_ingredients",
      "recipes",
      "recipes_cache",
      "realtime_events",
      "rate_limits",
      "audit_log",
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

function makeFakeProvider(suggestedDish: string): AiProvider {
  return {
    name: "GEMINI",
    isEnabledAndConfigured: () => true,
    getModelName: () => "gemini-2.0-flash",
    recommendMeal: vi.fn(async () => ({
      provider: "GEMINI" as const,
      model: "gemini-2.0-flash",
      recommendation: {
        suggestedDish,
        alternativeDishes: ["Vegetable Pulao", "Dal Fry"],
        repetitiveDishes: ["Sambar"],
        varietySuggestions: ["Rotate Sunday gravy dish while keeping Chapati."],
        reasoning: "Selected approved vegetarian dish with balanced nutrition.",
        dataConsidered: ["resolvedMenu", "authoritativeCount", "approvedRecipeCatalog"],
        missingDataNotes: null,
        insufficientContext: false,
      },
    })),
  };
}

describe("AI Recommendation Real-PostgreSQL Integration (Phase 4)", () => {
  beforeEach(async () => {
    await resetDb();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("persists PENDING recommendation, requires approval + explicit apply, preserves MenuCycle, and detects stale state", async () => {
    const pwHash = await hashPassword("Pass1234!");
    const admin = await prisma.user.create({
      data: {
        email: "admin-ai@test.edu",
        name: "Admin AI",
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

    // Approve Veg Biryani so deterministic ingredient calculation succeeds
    const vegBiryani = await prisma.recipe.findUniqueOrThrow({
      where: { normalizedDishName: "veg biryani" },
    });
    const approvedRecipe = await approveRecipe({
      id: vegBiryani.id,
      actorId: admin.id,
      actorRole: Role.ADMIN,
      ipAddress: "127.0.0.1",
    });

    // Seed 2 approved active students
    const stuUsers: string[] = [];
    for (let i = 1; i <= 2; i++) {
      const u = await prisma.user.create({
        data: {
          email: `stu-ai-${i}@test.edu`,
          name: `Student AI ${i}`,
          passwordHash: pwHash,
          role: Role.STUDENT,
          isActive: true,
          emailVerifiedAt: new Date(),
        },
      });
      const p = await prisma.studentProfile.create({
        data: {
          userId: u.id,
          usn: `2BA24CS01${i}`,
          messId: `MESS-000${i}`,
          roomNumber: `B-20${i}`,
          phoneEncrypted: encryptPhone(`900000001${i}`),
          photoThumbPath: `students/${i}/t.webp`,
          photoFullPath: `students/${i}/f.webp`,
          approvalStatus: ApprovalStatus.APPROVED,
          consentAcceptedAt: new Date(),
        },
      });
      await prisma.subscription.create({
        data: {
          studentId: p.id,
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
      stuUsers.push(u.id);
    }

    const mealDate = "2026-12-21"; // Week 1 Monday Lunch: Rice, Chapati, Sambar, Beans Palya, Rasam, Curd
    const beforeCutoff = istDateTimeToUtcDate(mealDate, 360); // 06:00 IST (Lunch cutoff is 08:30 IST)

    const generated = await generateMealRecommendation(
      {
        adminUserId: admin.id,
        actorRole: Role.ADMIN,
        mealDate,
        mealType: MealType.LUNCH,
        targetDishToReplace: "Rice",
        ipAddress: "127.0.0.1",
        now: beforeCutoff,
      },
      { primaryProvider: makeFakeProvider("Veg Biryani"), skipRateLimit: true }
    );

    expect(generated.status).toBe(RecommendationStatus.PENDING);
    expect(generated.mealCountUsed).toBe(2);
    expect(generated.recipeId).toBe(approvedRecipe.id);
    expect(generated.recipeVersion).toBe(approvedRecipe.version);
    expect(generated.proposedDishes).toContain("Chapati");
    expect(generated.proposedDishes).toContain("Veg Biryani");

    // MenuItem does NOT exist yet before approval + apply
    expect(
      await prisma.menuItem.findUnique({
        where: { mealDate_mealType: { mealDate, mealType: MealType.LUNCH } },
      })
    ).toBeNull();

    // Approve recommendation -> STILL must not alter MenuItem until explicit apply
    const approvedRec = await reviewRecommendation({
      id: generated.id,
      actorId: admin.id,
      actorRole: Role.ADMIN,
      decision: "APPROVE",
      reviewNote: "Approved for Monday override",
      ipAddress: "127.0.0.1",
      now: beforeCutoff,
    });
    expect(approvedRec.status).toBe(RecommendationStatus.APPROVED);
    expect(
      await prisma.menuItem.findUnique({
        where: { mealDate_mealType: { mealDate, mealType: MealType.LUNCH } },
      })
    ).toBeNull();

    // Apply explicitly -> creates MenuItem daily override while leaving 42 MenuCycle rows untouched
    const applied = await applyApprovedRecommendation({
      id: generated.id,
      actorId: admin.id,
      actorRole: Role.ADMIN,
      ipAddress: "127.0.0.1",
      now: beforeCutoff,
    });
    expect(applied.recommendation.status).toBe(RecommendationStatus.APPLIED);
    expect(applied.menuItem.dishes).toContain("Chapati");
    expect(applied.menuItem.dishes).toContain("Veg Biryani");
    expect(await prisma.menuCycle.count()).toBe(42);

    const resolvedMonday = await getResolvedMenuForRange(mealDate, 1);
    const lunch = resolvedMonday.days[0]?.meals.find((m) => m.mealType === MealType.LUNCH);
    expect(lunch?.source).toBe("DAILY");
    expect(lunch?.dishes).toContain("Veg Biryani");

    // Duplicate apply must reject cleanly
    await expect(
      applyApprovedRecommendation({
        id: generated.id,
        actorId: admin.id,
        actorRole: Role.ADMIN,
        ipAddress: "127.0.0.1",
        now: beforeCutoff,
      })
    ).rejects.toThrow(/Only APPROVED/i);

    // Now test stale detection: generate for 2026-12-22 LUNCH, then student 1 cancels -> mark STALE
    const dinnerOrTueDate = "2026-12-22";
    const tueBeforeCutoff = istDateTimeToUtcDate(dinnerOrTueDate, 360);
    const secondRec = await generateMealRecommendation(
      {
        adminUserId: admin.id,
        actorRole: Role.ADMIN,
        mealDate: dinnerOrTueDate,
        mealType: MealType.LUNCH,
        targetDishToReplace: "Rice",
        ipAddress: "127.0.0.1",
        now: tueBeforeCutoff,
      },
      { primaryProvider: makeFakeProvider("Veg Biryani"), skipRateLimit: true }
    );

    await cancelMealsForStudent({
      userId: stuUsers[0]!,
      dates: [dinnerOrTueDate],
      meals: [MealType.LUNCH],
      ipAddress: "127.0.0.1",
      now: tueBeforeCutoff,
    });

    await expect(
      reviewRecommendation({
        id: secondRec.id,
        actorId: admin.id,
        actorRole: Role.ADMIN,
        decision: "APPROVE",
        ipAddress: "127.0.0.1",
        now: tueBeforeCutoff,
      })
    ).rejects.toThrow(/stale/i);

    const refreshed = await prisma.aiRecommendation.findUniqueOrThrow({
      where: { id: secondRec.id },
    });
    expect(refreshed.status).toBe(RecommendationStatus.STALE);

    const auditActions = (
      await prisma.auditLog.findMany({ orderBy: { createdAt: "asc" } })
    ).map((a) => a.action);
    expect(auditActions).toContain("AI_RECOMMENDATION_GENERATED");
    expect(auditActions).toContain("AI_RECOMMENDATION_APPROVED");
    expect(auditActions).toContain("AI_RECOMMENDATION_APPLIED");
    expect(auditActions).toContain("AI_RECOMMENDATION_MARKED_STALE");
  });
});
