"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AdminShell } from "@/components/layout/admin-shell";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatInr } from "@/lib/money/paise";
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

  return (
    <AdminShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Mess Analytics &amp; Reports</h1>
            <p className="text-sm text-muted-foreground">
              Student-wise, meal-wise, and day-wise breakdowns with deterministic insights.
            </p>
          </div>
          {data && (
            <Badge variant="outline">Data available: {data.report.dataAvailableDays} days</Badge>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            className="h-10 rounded-md border border-input bg-background px-3 text-sm"
            value={range}
            onChange={(e) => setRange(e.target.value as RangeOpt)}
          >
            <option value="1d">1 Day (Today)</option>
            <option value="3m">3 Months (Last 90 days)</option>
            <option value="6m">6 Months</option>
            <option value="12m">12 Months</option>
            <option value="custom">Custom Range</option>
          </select>
          <select
            className="h-10 rounded-md border border-input bg-background px-3 text-sm"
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
                className="w-40"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
              />
              <Input
                type="date"
                className="w-40"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
              />
            </>
          )}
          <div className="ml-auto flex flex-wrap gap-2">
            <a
              href={exportUrl("csv")}
              className="inline-flex h-9 items-center rounded-md border bg-background px-3 text-xs font-medium hover:bg-accent"
            >
              Export CSV
            </a>
            <a
              href={exportUrl("xlsx")}
              className="inline-flex h-9 items-center rounded-md border bg-background px-3 text-xs font-medium hover:bg-accent"
            >
              Export Excel
            </a>
            <a
              href={exportUrl("pdf")}
              className="inline-flex h-9 items-center rounded-md border bg-background px-3 text-xs font-medium hover:bg-accent"
            >
              Export PDF
            </a>
          </div>
        </div>

        {error && <Alert variant="destructive">{error}</Alert>}

        {data && (
          <>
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
              </CardHeader>
              <CardContent>
                {data.report.rows.length === 0 ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">
                    No data rows available to chart for this range.
                  </p>
                ) : (
                  <div className="h-72 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data.report.rows.slice(0, 31)}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                        <YAxis allowDecimals={false} />
                        <Tooltip />
                        <Legend />
                        <Bar dataKey="served" name="Served" fill="#1d855f" />
                        <Bar dataKey="cancelled" name="Cancelled" fill="#f59e0b" />
                        <Bar dataKey="noShow" name="No-Show" fill="#ef4444" />
                        <Bar dataKey="guests" name="Guests" fill="#3b82f6" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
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
                <div className="overflow-x-auto">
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
