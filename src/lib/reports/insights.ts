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

/**
 * Selects the most informative rows for the bar chart so older zero-activity days
 * never push recent meal activity off a 31-bar window.
 */
export function selectReportChartRows(
  rows: ReportRowMetric[],
  view: "student" | "meal" | "day",
  maxBars = 31
): ReportRowMetric[] {
  if (rows.length <= maxBars || maxBars <= 0) {
    return rows;
  }

  if (view === "day") {
    const activeRows = rows.filter(
      (r) => r.served > 0 || r.cancelled > 0 || r.noShow > 0 || r.guests > 0
    );
    return (activeRows.length > 0 ? activeRows : rows).slice(-maxBars);
  }

  if (view === "student") {
    return [...rows]
      .sort((a, b) => {
        const aActivity = a.served + a.cancelled + a.noShow + a.guests;
        const bActivity = b.served + b.cancelled + b.noShow + b.guests;
        if (bActivity !== aActivity) return bActivity - aActivity;
        if (b.booked !== a.booked) return b.booked - a.booked;
        return a.label.localeCompare(b.label);
      })
      .slice(0, maxBars);
  }

  return rows.slice(0, maxBars);
}
