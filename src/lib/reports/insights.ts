import { formatInr } from "@/lib/money/paise";

export interface ReportRowMetric {
  key: string;
  label: string;
  booked: number;
  served: number;
  cancelled: number;
  noShow: number;
  refundCreditPaise: number;
  guests: number;
}

export interface ReportTotals {
  booked: number;
  served: number;
  cancelled: number;
  noShow: number;
  refundCreditPaise: number;
  guests: number;
}

/**
 * Generates deterministic human-readable insights from computed metrics using fixed templates (no AI).
 * Safe on empty or single-row datasets.
 */
export function buildReportInsights(input: {
  startDate: string;
  endDate: string;
  view: "student" | "meal" | "day";
  rows: ReportRowMetric[];
  totals: ReportTotals;
  dataAvailableDays: number;
}): string[] {
  const { startDate, endDate, rows, totals, dataAvailableDays } = input;

  if (totals.booked === 0 && totals.guests === 0 && rows.length === 0) {
    return [
      `No meal activity was recorded between ${startDate} and ${endDate} (IST).`,
      `Data available in system: ${dataAvailableDays} day(s).`,
    ];
  }

  const denom = Math.max(1, totals.booked);
  const servedPct = Math.round((totals.served / denom) * 100);
  const cancelledPct = Math.round((totals.cancelled / denom) * 100);
  const noShowPct = Math.round((totals.noShow / denom) * 100);

  const insights: string[] = [
    `Across ${startDate} to ${endDate} (IST), ${totals.served} of ${totals.booked} booked student meals were served (${servedPct}% attendance).`,
    `${totals.cancelled} meals were cancelled (${cancelledPct}%), accruing ${formatInr(totals.refundCreditPaise)} in refund credits.`,
    `${totals.noShow} no-show(s) were recorded (${noShowPct}% of booked meals), with ${totals.guests} guest meal(s) recorded.`,
  ];

  const nonZeroServed = rows.filter((r) => r.served > 0);
  if (nonZeroServed.length > 0) {
    const peak = [...nonZeroServed].sort((a, b) => b.served - a.served)[0]!;
    insights.push(
      `Highest served volume in this view was "${peak.label}" with ${peak.served} meal(s) served.`
    );
  }

  if (dataAvailableDays > 0) {
    insights.push(`Historical dataset span currently available: ${dataAvailableDays} day(s).`);
  }

  return insights;
}
