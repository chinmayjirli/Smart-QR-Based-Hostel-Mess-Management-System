import { MealType, Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { toIstDateString } from "@/lib/time/ist";
import { getDailyServingList, getMealCountsAndEnsureSnapshot } from "@/services/counts.service";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    await requireAuth(Role.ADMIN);
    const mealDate = req.nextUrl.searchParams.get("mealDate") ?? toIstDateString();
    const mealTypeParam = req.nextUrl.searchParams.get("mealType");

    if (mealTypeParam && Object.values(MealType).includes(mealTypeParam as MealType)) {
      const mealType = mealTypeParam as MealType;
      const [summary, servingList] = await Promise.all([
        getMealCountsAndEnsureSnapshot(mealDate, mealType),
        getDailyServingList(mealDate, mealType),
      ]);
      return NextResponse.json({ summary, servingList });
    }

    const summaries = await Promise.all(
      [MealType.BREAKFAST, MealType.LUNCH, MealType.DINNER].map((m) =>
        getMealCountsAndEnsureSnapshot(mealDate, m)
      )
    );
    return NextResponse.json({ mealDate, summaries });
  } catch (err) {
    return handleApiError(err);
  }
}
