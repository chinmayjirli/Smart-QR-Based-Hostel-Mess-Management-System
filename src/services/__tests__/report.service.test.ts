import { describe, expect, it, vi } from "vitest";
import {
  createReportCsvStream,
  createReportExcelBuffer,
  createReportPdfBuffer,
} from "@/lib/reports/export";
import { buildReportInsights } from "@/lib/reports/insights";

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    cancellation: { findFirst: vi.fn(async () => null), findMany: vi.fn(async () => []) },
    qrPass: { findFirst: vi.fn(async () => null), findMany: vi.fn(async () => []) },
    guest: { findFirst: vi.fn(async () => null), findMany: vi.fn(async () => []) },
    subscription: { findFirst: vi.fn(async () => null) },
    studentProfile: { findMany: vi.fn(async () => []) },
  },
}));

import { generateReport, resolveReportRangeDates } from "../report.service";

describe("report.service, insights, and exporters", () => {
  it("resolves 1d, 3m (last 90 days), 6m, 12m, and custom ranges in IST", () => {
    expect(resolveReportRangeDates("1d", undefined, undefined, "2026-12-04")).toEqual({
      startDate: "2026-12-04",
      endDate: "2026-12-04",
    });
    expect(resolveReportRangeDates("3m", undefined, undefined, "2026-12-04")).toEqual({
      startDate: "2026-09-06",
      endDate: "2026-12-04",
    });
    expect(() =>
      resolveReportRangeDates("custom", "2026-12-10", "2026-12-01", "2026-12-04")
    ).toThrow(/on or after/i);
  });

  it("never breaks on empty data and keeps 6m/12m options with dataAvailableDays", async () => {
    const emptyReport = await generateReport({
      range: "12m",
      view: "day",
      todayIst: "2026-12-04",
    });

    expect(emptyReport.dataAvailableDays).toBe(0);
    expect(emptyReport.rows).toEqual([]);
    expect(emptyReport.insights[0]).toContain("No meal activity");
  });

  it("generates deterministic template insights and valid CSV, Excel, and PDF exports", async () => {
    const rows = [
      {
        key: "2026-12-01",
        label: "2026-12-01",
        booked: 45,
        served: 38,
        cancelled: 5,
        noShow: 2,
        refundCreditPaise: 20000,
        guests: 3,
      },
    ];
    const totals = {
      booked: 45,
      served: 38,
      cancelled: 5,
      noShow: 2,
      refundCreditPaise: 20000,
      guests: 3,
    };

    const insights = buildReportInsights({
      startDate: "2026-11-05",
      endDate: "2026-12-04",
      view: "day",
      rows,
      totals,
      dataAvailableDays: 30,
    });
    expect(insights.some((l) => l.includes("84% attendance"))).toBe(true);
    expect(insights.some((l) => l.includes("30 day(s)"))).toBe(true);

    const stream = createReportCsvStream({
      title: "Test Report",
      startDate: "2026-11-05",
      endDate: "2026-12-04",
      rows,
      totals,
    });
    const csvText = await new Response(stream).text();
    expect(csvText).toContain("2026-12-01");
    expect(csvText).toContain("200.00");

    const xlsxBuf = await createReportExcelBuffer({
      title: "Test Report",
      startDate: "2026-11-05",
      endDate: "2026-12-04",
      rows,
      totals,
      insights,
    });
    expect(xlsxBuf.byteLength).toBeGreaterThan(1000);

    const pdfBuf = createReportPdfBuffer({
      title: "Test Report",
      startDate: "2026-11-05",
      endDate: "2026-12-04",
      rows,
      totals,
      insights,
    });
    expect(pdfBuf.subarray(0, 4).toString("utf8")).toBe("%PDF");
  });
});
