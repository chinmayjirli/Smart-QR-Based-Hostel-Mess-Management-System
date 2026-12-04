import { ApprovalStatus, MealType } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    studentProfile: {
      findUnique: vi.fn(async () => ({
        id: "prof_1",
        approvalStatus: ApprovalStatus.APPROVED,
      })),
    },
    rating: {
      upsert: vi.fn(async ({ create }: { create: Record<string, unknown> }) => ({
        id: "rat_1",
        ...create,
      })),
      findMany: vi.fn(async () => [
        {
          id: "rat_1",
          mealDate: "2026-12-04",
          mealType: MealType.LUNCH,
          score: 5,
          comment: "Tasty",
          student: { messId: "MESS-0001", user: { name: "Aarav" } },
        },
        {
          id: "rat_2",
          mealDate: "2026-12-04",
          mealType: MealType.LUNCH,
          score: 3,
          comment: null,
          student: { messId: "MESS-0002", user: { name: "Diya" } },
        },
      ]),
    },
  },
}));

import { getRatingsReportForAdmin, submitMealRating } from "../rating.service";

describe("rating.service", () => {
  it("validates score 1-5 and rejects future meal ratings", async () => {
    const now = new Date("2026-12-04T07:00:00.000Z"); // 2026-12-04 IST
    await expect(
      submitMealRating({
        userId: "user_1",
        mealDate: "2026-12-05",
        mealType: MealType.LUNCH,
        score: 5,
        now,
      })
    ).rejects.toThrow(/future/i);

    await expect(
      submitMealRating({
        userId: "user_1",
        mealDate: "2026-12-04",
        mealType: MealType.LUNCH,
        score: 6,
        now,
      })
    ).rejects.toThrow(/1 and 5/i);
  });

  it("computes per-meal and overall rating averages for admin reports", async () => {
    const report = await getRatingsReportForAdmin();
    expect(report.totalCount).toBe(2);
    expect(report.overallAverage).toBe(4);
    expect(report.byMeal.LUNCH.average).toBe(4);
  });
});
