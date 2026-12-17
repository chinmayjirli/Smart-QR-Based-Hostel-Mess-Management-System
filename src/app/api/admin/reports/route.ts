import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { istDateStringSchema } from "@/lib/validation/admin";
import {
  generateReport,
  getSpecialReports,
  resolveReportRangeDates,
} from "@/services/report.service";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  range: z.enum(["1d", "3m", "6m", "12m", "custom"]).default("3m"),
  view: z.enum(["student", "meal", "day"]).default("day"),
  startDate: istDateStringSchema.optional(),
  endDate: istDateStringSchema.optional(),
});

export async function GET(req: NextRequest) {
  try {
    await requireAuth(Role.ADMIN);
    const parsed = querySchema.parse({
      range: req.nextUrl.searchParams.get("range") ?? "3m",
      view: req.nextUrl.searchParams.get("view") ?? "day",
      startDate: req.nextUrl.searchParams.get("startDate") || undefined,
      endDate: req.nextUrl.searchParams.get("endDate") || undefined,
    });

    const { startDate, endDate } = resolveReportRangeDates(
      parsed.range,
      parsed.startDate,
      parsed.endDate
    );

    const [report, special] = await Promise.all([
      generateReport({
        range: parsed.range,
        view: parsed.view,
        customStart: parsed.startDate,
        customEnd: parsed.endDate,
      }),
      getSpecialReports(startDate, endDate),
    ]);

    return NextResponse.json({ report, special });
  } catch (err) {
    return handleApiError(err);
  }
}
