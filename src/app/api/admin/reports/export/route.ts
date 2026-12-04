import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import {
  createReportCsvStream,
  createReportExcelBuffer,
  createReportPdfBuffer,
} from "@/lib/reports/export";
import { istDateStringSchema } from "@/lib/validation/admin";
import { generateReport } from "@/services/report.service";

export const dynamic = "force-dynamic";

const exportQuerySchema = z.object({
  format: z.enum(["csv", "xlsx", "pdf"]).default("csv"),
  range: z.enum(["1d", "3m", "6m", "12m", "custom"]).default("3m"),
  view: z.enum(["student", "meal", "day"]).default("day"),
  startDate: istDateStringSchema.optional(),
  endDate: istDateStringSchema.optional(),
});

export async function GET(req: NextRequest) {
  try {
    await requireAuth(Role.ADMIN);
    const parsed = exportQuerySchema.parse({
      format: req.nextUrl.searchParams.get("format") ?? "csv",
      range: req.nextUrl.searchParams.get("range") ?? "3m",
      view: req.nextUrl.searchParams.get("view") ?? "day",
      startDate: req.nextUrl.searchParams.get("startDate") || undefined,
      endDate: req.nextUrl.searchParams.get("endDate") || undefined,
    });

    const report = await generateReport({
      range: parsed.range,
      view: parsed.view,
      customStart: parsed.startDate,
      customEnd: parsed.endDate,
    });

    const title = `Mess Report (${report.view.toUpperCase()})`;
    const baseFilename = `mess-report-${report.view}-${report.startDate}-to-${report.endDate}`;

    if (parsed.format === "csv") {
      const stream = createReportCsvStream({
        title,
        startDate: report.startDate,
        endDate: report.endDate,
        rows: report.rows,
        totals: report.totals,
      });
      return new NextResponse(stream, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${baseFilename}.csv"`,
        },
      });
    }

    if (parsed.format === "xlsx") {
      const buf = await createReportExcelBuffer({
        title,
        startDate: report.startDate,
        endDate: report.endDate,
        rows: report.rows,
        totals: report.totals,
        insights: report.insights,
      });
      return new NextResponse(new Uint8Array(buf), {
        status: 200,
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="${baseFilename}.xlsx"`,
        },
      });
    }

    const pdfBuf = createReportPdfBuffer({
      title,
      startDate: report.startDate,
      endDate: report.endDate,
      rows: report.rows,
      totals: report.totals,
      insights: report.insights,
    });
    return new NextResponse(new Uint8Array(pdfBuf), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${baseFilename}.pdf"`,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
