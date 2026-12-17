"use client";

import React, { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { AdminShell } from "@/components/layout/admin-shell";
import { RealtimeBridge } from "@/components/realtime/realtime-provider";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatInr } from "@/lib/money/paise";

const ReportsAttendanceChart = dynamic(
  () =>
    import("@/components/admin/reports-attendance-chart").then(
      (mod) => mod.ReportsAttendanceChart
    ),
  {
    ssr: false,
    loading: () => (
      <div className="h-72 w-full animate-pulse rounded-md bg-light-surface-subtle sm:h-80" />
    ),
  }
);
import { selectReportChartRows } from "@/lib/reports/insights";
import { addIstDays, toIstDateString } from "@/lib/time/ist";

type RangeOpt = "1d" | "3m" | "6m" | "12m" | "custom";
type ViewOpt = "day" | "meal" | "student";

interface ReportPayload {
  report: {
    range: RangeOpt;
    view: ViewOpt;
    startDate: string;
    endDate: string;
    dataAvailableDays: number;
    rows: Array<{
      key: string;
      label: string;
      booked: number;
      served: number;
      cancelled: number;
      noShow: number;
      refundCreditPaise: number;
      guests: number;
    }>;
    totals: {
      booked: number;
      served: number;
      cancelled: number;
      noShow: number;
      refundCreditPaise: number;
      guests: number;
    };
    insights: string[];
  };
  special: {
    guestPayments: Array<{
      id: string;
      mealDate: string;
      mealType: string;
      hostLabel: string;
      isWalkIn: boolean;
      guestCount: number;
      amountPaise: number;
      paymentMode: string;
      recordedBy: string;
    }>;
    guestTotals: {
      totalGuests: number;
      totalPaise: number;
      cashPaise: number;
      upiPaise: number;
    };
    expiringPlans: Array<{
      studentProfileId: string;
      messId: string | null;
      name: string;
      planType: string | null;
      endDate: string | null;
      lifecycleState: string;
      daysUntilEnd: number | null;
    }>;
    refundList: {
      term: { name: string; startDate: string; endDate: string };
      rows: Array<{
        studentProfileId: string;
        messId: string | null;
        name: string;
        amountPaise: number;
        status: string;
      }>;
    } | null;
  };
}

export default function AdminReportsPage() {
  const [range, setRange] = useState<RangeOpt>("3m");
  const [view, setView] = useState<ViewOpt>("day");
  const [customStart, setCustomStart] = useState(() => addIstDays(toIstDateString(), -29));
  const [customEnd, setCustomEnd] = useState(() => toIstDateString());
  const [data, setData] = useState<ReportPayload | null>(null);
  const [ratings, setRatings] = useState<{
    totalCount: number;
    overallAverage: number;
    recent: Array<{
      id: string;
      mealDate: string;
      mealType: string;
      score: number;
      comment: string | null;
      studentLabel: string;
    }>;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    const params = new URLSearchParams({ range, view });
    if (range === "custom") {
      params.set("startDate", customStart);
      params.set("endDate", customEnd);
    }
    const [res, ratingsRes] = await Promise.all([
      fetch(`/api/admin/reports?${params.toString()}`),
      fetch("/api/admin/ratings"),
    ]);
    const json = (await res.json()) as ReportPayload & { error?: { message: string } };
    if (!res.ok) return setError(json.error?.message ?? "Failed to load reports.");
    setData(json);
    if (ratingsRes.ok) {
      setRatings(await ratingsRes.json());
    }
  }, [customEnd, customStart, range, view]);

  useEffect(() => {
    void load();
  }, [load]);

  const exportUrl = (format: "csv" | "xlsx" | "pdf") => {
    const params = new URLSearchParams({ format, range, view });
    if (range === "custom") {
      params.set("startDate", customStart);
      params.set("endDate", customEnd);
    }
    return `/api/admin/reports/export?${params.toString()}`;
  };

  const bookedTotal = data?.report.totals.booked ?? 0;
  const servedTotal = data?.report.totals.served ?? 0;
  const cancelledTotal = data?.report.totals.cancelled ?? 0;
  const chartRows = data ? selectReportChartRows(data.report.rows, view, 31) : [];
  const attendancePct = bookedTotal > 0 ? Math.round((servedTotal / bookedTotal) * 100) : 0;
  const ringCirc = 163.36;
  const ringDashOffset = ringCirc - (attendancePct / 100) * ringCirc;

  return (
    <AdminShell>
      <RealtimeBridge
        events={[
          "qr.served",
          "qr.scan_recorded",
          "guest.booked",
          "guest.served",
          "meal.cancelled",
          "meal.uncancelled",
          "meal.closed",
          "meal.reopened",
          "rating.submitted",
          "refund.paid",
        ]}
        onEvent={() => void load()}
        onResync={() => void load()}
      />
      <div className="space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-light-outline-variant pb-4">
          <div>
            <h1 className="font-headline text-2xl font-bold tracking-tight text-light-on-surface sm:text-3xl">
              Mess Analytics &amp; Reports
            </h1>
            <p className="font-body text-sm text-light-on-surface-variant">
              Student-wise, meal-wise, and day-wise breakdowns with deterministic insights.
            </p>
          </div>
          {data && (
            <Badge
              variant="outline"
              className="rounded-full bg-light-surface px-3 py-1 font-label text-xs tabular-nums shadow-sm"
            >
              Data available: {data.report.dataAvailableDays} days
            </Badge>
          )}
        </header>

        {/* Stitch Range Pill Tabs + Export Strip */}
        <div className="flex flex-wrap items-center gap-3 rounded-md border border-light-outline-variant bg-light-surface p-gutter-md shadow-sm">
          <div className="inline-flex flex-wrap items-center gap-1 rounded bg-light-surface-subtle p-1 border border-light-outline-variant">
            {(
              [
                ["1d", "1 Day"],
                ["3m", "3 Months"],
                ["6m", "6 Months"],
                ["12m", "12 Months"],
                ["custom", "Custom"],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setRange(val)}
                className={
                  range === val
                    ? "min-h-[38px] sm:min-h-0 px-3 py-1.5 rounded bg-light-primary text-light-on-primary font-label text-xs font-semibold shadow-sm"
                    : "min-h-[38px] sm:min-h-0 px-3 py-1.5 rounded text-light-on-surface-variant font-label text-xs font-medium hover:bg-light-surface"
                }
              >
                {label}
              </button>
            ))}
          </div>

          <select
            aria-label="Breakdown view"
            className="h-9 rounded-md border border-light-outline-variant bg-light-surface-subtle px-3 font-label text-xs font-medium text-light-on-surface"
            value={view}
            onChange={(e) => setView(e.target.value as ViewOpt)}
          >
            <option value="day">Day-wise</option>
            <option value="meal">Meal-wise</option>
            <option value="student">Student-wise</option>
          </select>

          {range === "custom" && (
            <>
              <Input
                type="date"
                className="h-9 w-36 font-mono text-xs"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
              />
              <Input
                type="date"
                className="h-9 w-36 font-mono text-xs"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
              />
            </>
          )}

          <div className="ml-auto flex flex-wrap gap-2">
            <a
              href={exportUrl("csv")}
              className="inline-flex h-9 items-center rounded border border-light-outline-variant bg-light-surface-subtle px-3 font-label text-xs font-semibold text-light-on-surface hover:bg-light-surface-container-low"
            >
              Export CSV
            </a>
            <a
              href={exportUrl("xlsx")}
              className="inline-flex h-9 items-center rounded border border-light-outline-variant bg-light-surface-subtle px-3 font-label text-xs font-semibold text-light-on-surface hover:bg-light-surface-container-low"
            >
              Export Excel
            </a>
            <a
              href={exportUrl("pdf")}
              className="inline-flex h-9 items-center rounded bg-light-primary px-3 font-label text-xs font-semibold text-light-on-primary hover:bg-light-primary-container"
            >
              Export PDF
            </a>
          </div>
        </div>

        {error && <Alert variant="destructive">{error}</Alert>}

        {!data && !error && (
          <div className="space-y-4">
            <div className="h-32 animate-pulse rounded-md border border-light-outline-variant bg-light-surface" />
            <div className="h-72 animate-pulse rounded-md border border-light-outline-variant bg-light-surface" />
            <div className="h-56 animate-pulse rounded-md border border-light-outline-variant bg-light-surface" />
          </div>
        )}

        {data && (
          <>
            {/* Stitch Attendance Ring + Totals KPI Row */}
            <section className="rounded-md border border-light-outline-variant bg-light-surface p-gutter-lg shadow-sm grid grid-cols-1 gap-gutter-md lg:grid-cols-12 items-center">
              <div className="lg:col-span-4 flex items-center gap-4">
                <div className="relative flex h-16 w-16 shrink-0 items-center justify-center">
                  <svg className="h-16 w-16 -rotate-90" viewBox="0 0 64 64" aria-hidden="true">
                    <circle
                      cx="32"
                      cy="32"
                      r="26"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="6"
                      className="text-light-surface-container"
                    />
                    <circle
                      cx="32"
                      cy="32"
                      r="26"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="6"
                      strokeLinecap="round"
                      strokeDasharray={ringCirc}
                      strokeDashoffset={ringDashOffset}
                      className="text-light-success"
                    />
                  </svg>
                  <span className="absolute font-label text-xs font-bold text-light-success tabular-nums">
                    {attendancePct}%
                  </span>
                </div>
                <div className="flex flex-col">
                  <h2 className="font-headline text-headline-sm text-light-on-surface">
                    Dining Attendance Rate
                  </h2>
                  <span className="font-body text-xs text-light-on-surface-variant tabular-nums">
                    {data.report.startDate} to {data.report.endDate}
                  </span>
                </div>
              </div>

              <div className="lg:col-span-8 grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                <div className="rounded border border-light-outline-variant bg-light-surface-subtle p-3">
                  <div className="font-headline text-lg font-bold text-light-on-surface tabular-nums">
                    {servedTotal}
                  </div>
                  <div className="font-label text-[11px] text-light-on-surface-variant">
                    Meals Served
                  </div>
                </div>
                <div className="rounded border border-light-outline-variant bg-light-surface-subtle p-3">
                  <div className="font-headline text-lg font-bold text-light-primary tabular-nums">
                    {cancelledTotal}
                  </div>
                  <div className="font-label text-[11px] text-light-on-surface-variant">
                    Cancelled
                  </div>
                </div>
                <div className="rounded border border-light-outline-variant bg-light-surface-subtle p-3">
                  <div className="font-headline text-lg font-bold text-light-success tabular-nums">
                    {formatInr(data.report.totals.refundCreditPaise)}
                  </div>
                  <div className="font-label text-[11px] text-light-on-surface-variant">
                    Refund Credits
                  </div>
                </div>
                <div className="rounded border border-light-outline-variant bg-light-surface-subtle p-3">
                  <div className="font-headline text-lg font-bold text-light-on-surface tabular-nums">
                    {data.report.totals.guests}
                  </div>
                  <div className="font-label text-[11px] text-light-on-surface-variant">
                    Guest Meals
                  </div>
                </div>
              </div>
            </section>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Auto Insights ({data.report.startDate} to {data.report.endDate})
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="list-disc pl-5 text-sm space-y-1 text-muted-foreground">
                  {data.report.insights.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Meals &amp; Attendance Bar Chart</CardTitle>
                {data.report.rows.length > chartRows.length && (
                  <CardDescription>
                    {view === "day"
                      ? `Showing ${chartRows.length} most recent active days (out of ${data.report.rows.length} days in range)`
                      : `Showing top ${chartRows.length} active entries (out of ${data.report.rows.length})`}
                  </CardDescription>
                )}
              </CardHeader>
              <CardContent>
                {chartRows.length === 0 ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">
                    No data rows available to chart for this range.
                  </p>
                ) : (
                  <ReportsAttendanceChart rows={chartRows} view={view} />
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Summary Table ({data.report.rows.length} rows)
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-2 sm:hidden">
                  {data.report.rows.map((r) => (
                    <div
                      key={r.key}
                      className="rounded-md border border-light-outline-variant bg-light-surface-subtle p-3 text-xs space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 font-semibold text-light-on-surface">
                        <span className="truncate">{r.label}</span>
                        <span className="shrink-0 font-mono text-light-success tabular-nums">
                          {formatInr(r.refundCreditPaise)}
                        </span>
                      </div>
                      <div className="grid grid-cols-4 gap-1.5 text-center font-mono text-[11px] tabular-nums">
                        <div className="rounded bg-light-surface p-1 border border-light-outline-variant">
                          <span className="block text-[10px] text-light-on-surface-variant">Booked</span>
                          {r.booked}
                        </div>
                        <div className="rounded bg-light-surface p-1 border border-light-outline-variant">
                          <span className="block text-[10px] text-light-on-surface-variant">Served</span>
                          {r.served}
                        </div>
                        <div className="rounded bg-light-surface p-1 border border-light-outline-variant">
                          <span className="block text-[10px] text-light-on-surface-variant">Cancel</span>
                          {r.cancelled}
                        </div>
                        <div className="rounded bg-light-surface p-1 border border-light-outline-variant">
                          <span className="block text-[10px] text-light-on-surface-variant">Guests</span>
                          {r.guests}
                        </div>
                      </div>
                    </div>
                  ))}
                  <div className="rounded-md border border-light-outline bg-muted/40 p-3 text-xs font-semibold">
                    TOTAL: Booked {data.report.totals.booked} · Served {data.report.totals.served} · Cancelled {data.report.totals.cancelled} · {formatInr(data.report.totals.refundCreditPaise)}
                  </div>
                </div>
                <div className="hidden overflow-x-auto sm:block">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b text-muted-foreground">
                        <th className="py-2 pr-3">Group</th>
                        <th className="py-2 pr-3">Booked</th>
                        <th className="py-2 pr-3">Served</th>
                        <th className="py-2 pr-3">Cancelled</th>
                        <th className="py-2 pr-3">No-Show</th>
                        <th className="py-2 pr-3">Refund Credit</th>
                        <th className="py-2 pr-3">Guests</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.report.rows.map((r) => (
                        <tr key={r.key} className="border-b">
                          <td className="py-2 pr-3 font-medium">{r.label}</td>
                          <td className="py-2 pr-3">{r.booked}</td>
                          <td className="py-2 pr-3">{r.served}</td>
                          <td className="py-2 pr-3">{r.cancelled}</td>
                          <td className="py-2 pr-3">{r.noShow}</td>
                          <td className="py-2 pr-3">{formatInr(r.refundCreditPaise)}</td>
                          <td className="py-2 pr-3">{r.guests}</td>
                        </tr>
                      ))}
                      <tr className="bg-muted/40 font-semibold">
                        <td className="py-2 pr-3">TOTAL</td>
                        <td className="py-2 pr-3">{data.report.totals.booked}</td>
                        <td className="py-2 pr-3">{data.report.totals.served}</td>
                        <td className="py-2 pr-3">{data.report.totals.cancelled}</td>
                        <td className="py-2 pr-3">{data.report.totals.noShow}</td>
                        <td className="py-2 pr-3">
                          {formatInr(data.report.totals.refundCreditPaise)}
                        </td>
                        <td className="py-2 pr-3">{data.report.totals.guests}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>

            <div className="grid gap-6 md:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Guest Payments Special Report</CardTitle>
                  <CardDescription>
                    Total: {data.special.guestTotals.totalGuests} guests &middot;{" "}
                    {formatInr(data.special.guestTotals.totalPaise)} (Cash:{" "}
                    {formatInr(data.special.guestTotals.cashPaise)}, UPI:{" "}
                    {formatInr(data.special.guestTotals.upiPaise)})
                  </CardDescription>
                </CardHeader>
                <CardContent className="max-h-64 overflow-y-auto text-xs space-y-2">
                  {data.special.guestPayments.map((g) => (
                    <div key={g.id} className="flex justify-between border-b pb-1.5">
                      <div>
                        <p className="font-medium">
                          {g.mealDate} {g.mealType} &middot; {g.hostLabel}
                        </p>
                        <p className="text-muted-foreground">
                          {g.guestCount} guest(s) &middot; {g.paymentMode} &middot; By{" "}
                          {g.recordedBy}
                        </p>
                      </div>
                      <strong>{formatInr(g.amountPaise)}</strong>
                    </div>
                  ))}
                  {data.special.guestPayments.length === 0 && (
                    <p className="text-muted-foreground">No guest payments in this range.</p>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Expiring Plans &amp; Term Refunds</CardTitle>
                </CardHeader>
                <CardContent className="max-h-64 overflow-y-auto text-xs space-y-2">
                  {data.special.expiringPlans.map((ep) => (
                    <div key={ep.studentProfileId} className="flex justify-between border-b pb-1.5">
                      <span>
                        {ep.name} ({ep.messId ?? "—"}) &middot; Ends {ep.endDate ?? "N/A"}
                      </span>
                      <Badge variant={ep.lifecycleState === "EXPIRED" ? "destructive" : "warning"}>
                        {ep.lifecycleState}
                      </Badge>
                    </div>
                  ))}
                  {data.special.refundList && (
                    <p className="pt-2 text-muted-foreground">
                      Active term ({data.special.refundList.term.name}) refund candidates:{" "}
                      {data.special.refundList.rows.length}
                    </p>
                  )}
                </CardContent>
              </Card>
            </div>

            {ratings && (
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">
                    Student Meal Ratings (Avg: {ratings.overallAverage}/5 across{" "}
                    {ratings.totalCount} rating(s))
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-xs">
                  {ratings.recent.slice(0, 10).map((rt) => (
                    <div key={rt.id} className="flex justify-between border-b pb-1.5">
                      <span>
                        <strong>{rt.mealDate}</strong> {rt.mealType} &middot; {rt.studentLabel}
                        {rt.comment ? ` — "${rt.comment}"` : ""}
                      </span>
                      <Badge variant="outline">{rt.score} / 5</Badge>
                    </div>
                  ))}
                  {ratings.recent.length === 0 && (
                    <p className="text-muted-foreground">No meal ratings submitted yet.</p>
                  )}
                </CardContent>
              </Card>
            )}
          </>
        )}
      </div>
    </AdminShell>
  );
}
