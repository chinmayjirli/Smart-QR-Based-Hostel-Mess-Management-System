import { MealType, Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { addIstDays, toIstDateString } from "@/lib/time/ist";
import { getDailyServingList, getMealCountsAndEnsureSnapshot } from "@/services/counts.service";

export const dynamic = "force-dynamic";

function csvCell(val: string | number | null | undefined): string {
  const safe = String(val ?? "").replace(/"/g, '""');
  const guarded = /^[=+\-@]/.test(safe) ? `'${safe}` : safe;
  return `"${guarded}"`;
}

/**
 * Downloadable daily meal list generated the evening before for offline counter fallback.
 */
export async function GET(req: NextRequest) {
  try {
    await requireAuth(Role.ADMIN);
    const mealDate = req.nextUrl.searchParams.get("mealDate") ?? addIstDays(toIstDateString(), 1);

    const meals = [MealType.BREAKFAST, MealType.LUNCH, MealType.DINNER];
    const lines: string[] = [
      csvCell(`Offline Daily Meal Serving List for ${mealDate} (IST)`),
      ["Meal", "MESS ID", "Name", "USN", "Room", "Status", "Late Change"].join(","),
    ];

    for (const m of meals) {
      const [summary, list] = await Promise.all([
        getMealCountsAndEnsureSnapshot(mealDate, m),
        getDailyServingList(mealDate, m),
      ]);
      lines.push(
        [
          csvCell(`${m} SUMMARY`),
          csvCell(`Prep=${summary.prepCount}`),
          csvCell(`Eligible=${summary.eligibleCount}`),
          csvCell(`Cancelled=${summary.cancelledCount}`),
          csvCell(`PrebookedGuests=${summary.prebookedGuests}`),
          csvCell(`WalkInBuffer=${summary.walkInBuffer}`),
          "",
        ].join(",")
      );

      for (const row of list) {
        lines.push(
          [
            csvCell(m),
            csvCell(row.messId),
            csvCell(row.name),
            csvCell(row.usn),
            csvCell(row.roomNumber),
            csvCell(row.statusLabel),
            csvCell(row.isLateChange ? "YES" : "NO"),
          ].join(",")
        );
      }
    }

    return new NextResponse(lines.join("\n"), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="daily-meal-list-${mealDate}.csv"`,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
