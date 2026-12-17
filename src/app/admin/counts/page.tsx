"use client";

import React, { useCallback, useEffect, useState } from "react";
import { MealType } from "@prisma/client";
import { AdminShell } from "@/components/layout/admin-shell";
import { RealtimeBridge } from "@/components/realtime/realtime-provider";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { toIstDateString } from "@/lib/time/ist";

interface CountSummaryDto {
  mealDate: string;
  mealType: MealType;
  isLocked: boolean;
  eligibleCount: number;
  cancelledCount: number;
  prebookedGuests: number;
  walkInBuffer: number;
  prepCount: number;
  lateAdditions: number;
  lateCancellations: number;
  walkInActual: number;
  effectiveServeCount: number;
}

interface ServingRowDto {
  studentProfileId: string;
  messId: string | null;
  usn: string | null;
  name: string;
  roomNumber: string;
  statusLabel: string;
  isCancelled: boolean;
  isLateChange: boolean;
}

export default function AdminCountsPage() {
  const [mealDate, setMealDate] = useState(() => toIstDateString());
  const [mealType, setMealType] = useState<MealType>(MealType.LUNCH);
  const [summary, setSummary] = useState<CountSummaryDto | null>(null);
  const [servingList, setServingList] = useState<ServingRowDto[]>([]);

  const load = useCallback(async () => {
    const res = await fetch(`/api/admin/counts?mealDate=${mealDate}&mealType=${mealType}`);
    const json = (await res.json()) as {
      summary?: CountSummaryDto;
      servingList?: ServingRowDto[];
    };
    setSummary(json.summary ?? null);
    setServingList(json.servingList ?? []);
  }, [mealDate, mealType]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <AdminShell>
      <RealtimeBridge
        events={[
          "meal.cancelled",
          "meal.uncancelled",
          "meal.closed",
          "meal.reopened",
          "guest.booked",
          "guest.served",
          "qr.served",
          "student.approved",
          "student.suspended",
          "student.unsuspended",
          "subscription.updated",
        ]}
        onEvent={() => void load()}
        onResync={() => void load()}
      />
      <div className="space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-light-outline-variant pb-4">
          <div>
            <h1 className="font-headline text-2xl font-bold tracking-tight text-light-on-surface sm:text-3xl">
              Meal Management &amp; Daily Counts
            </h1>
            <p className="font-body text-sm text-light-on-surface-variant">
              Snapshots lock at the IST cut-off; admin late changes are tracked separately.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="date"
              className="w-40 bg-light-surface font-mono text-xs tabular-nums"
              value={mealDate}
              onChange={(e) => setMealDate(e.target.value)}
            />
            <select
              className="flex h-10 rounded-md border border-light-outline-variant bg-light-surface px-3 font-label text-xs font-semibold text-light-on-surface"
              value={mealType}
              onChange={(e) => setMealType(e.target.value as MealType)}
            >
              <option value={MealType.BREAKFAST}>Breakfast</option>
              <option value={MealType.LUNCH}>Lunch</option>
              <option value={MealType.DINNER}>Dinner</option>
            </select>
            <a
              href={`/api/admin/counts/evening-list?mealDate=${mealDate}`}
              className="inline-flex h-10 items-center rounded-md border border-light-outline-variant bg-light-surface px-3 font-label text-xs font-semibold text-light-on-surface shadow-sm hover:bg-light-surface-container-low"
            >
              Download Offline List (CSV)
            </a>
          </div>
        </header>

        {summary && (
          <div className="grid gap-4 sm:grid-cols-4">
            <Card className="border-light-outline-variant bg-light-surface shadow-sm">
              <CardHeader className="pb-2">
                <CardDescription>Snapshot Status</CardDescription>
                <CardTitle className="text-lg">
                  <Badge variant={summary.isLocked ? "success" : "warning"}>
                    {summary.isLocked ? "Locked at Cut-off" : "Live (Pre-Cut-off)"}
                  </Badge>
                </CardTitle>
              </CardHeader>
              <CardContent className="font-mono text-xs text-light-on-surface-variant tabular-nums">
                Eligible: {summary.eligibleCount} &middot; Cancelled: {summary.cancelledCount}
              </CardContent>
            </Card>
            <Card className="border-light-outline-variant bg-light-surface shadow-sm">
              <CardHeader className="pb-2">
                <CardDescription>Prep Count</CardDescription>
                <CardTitle className="font-headline text-2xl tabular-nums">
                  {summary.prepCount}
                </CardTitle>
              </CardHeader>
              <CardContent className="font-mono text-xs text-light-on-surface-variant tabular-nums">
                Guests: {summary.prebookedGuests} + Walk-in buffer: {summary.walkInBuffer}
              </CardContent>
            </Card>
            <Card className="border-light-outline-variant bg-light-surface shadow-sm">
              <CardHeader className="pb-2">
                <CardDescription>Late Changes (Post-Cut-off)</CardDescription>
                <CardTitle className="font-mono text-lg tabular-nums">
                  +{summary.lateAdditions} / -{summary.lateCancellations}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-light-on-surface-variant">
                Logged separately from locked snapshot
              </CardContent>
            </Card>
            <Card className="border-light-success bg-light-surface shadow-sm">
              <CardHeader className="pb-2">
                <CardDescription>Effective Serve Total</CardDescription>
                <CardTitle className="font-headline text-2xl text-light-success tabular-nums">
                  {summary.effectiveServeCount}
                </CardTitle>
              </CardHeader>
              <CardContent className="font-mono text-xs text-light-on-surface-variant tabular-nums">
                Includes {summary.walkInActual} walk-in guest(s)
              </CardContent>
            </Card>
          </div>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Daily Serving List ({servingList.length})</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2.5 sm:hidden">
              {servingList.map((row) => (
                <div
                  key={row.studentProfileId}
                  className="rounded-md border border-light-outline-variant bg-light-surface-subtle p-3 text-xs space-y-1.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-light-on-surface">
                      {row.name} ({row.messId ?? "—"})
                    </span>
                    <div className="flex flex-wrap items-center gap-1">
                      <Badge variant={row.isCancelled ? "destructive" : "success"}>
                        {row.statusLabel}
                      </Badge>
                      {row.isLateChange && <Badge variant="warning">late change</Badge>}
                    </div>
                  </div>
                  <p className="font-mono text-[11px] text-light-on-surface-variant tabular-nums">
                    USN: {row.usn ?? "—"} · Room {row.roomNumber}
                  </p>
                </div>
              ))}
            </div>
            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b text-muted-foreground">
                    <th className="py-2 pr-3">MESS ID</th>
                    <th className="py-2 pr-3">Name</th>
                    <th className="py-2 pr-3">USN</th>
                    <th className="py-2 pr-3">Room</th>
                    <th className="py-2 pr-3">Serving Verdict</th>
                  </tr>
                </thead>
                <tbody>
                  {servingList.map((row) => (
                    <tr key={row.studentProfileId} className="border-b">
                      <td className="py-2 pr-3 font-medium">{row.messId ?? "—"}</td>
                      <td className="py-2 pr-3">{row.name}</td>
                      <td className="py-2 pr-3">{row.usn ?? "—"}</td>
                      <td className="py-2 pr-3">{row.roomNumber}</td>
                      <td className="py-2 pr-3">
                        <Badge variant={row.isCancelled ? "destructive" : "success"}>
                          {row.statusLabel}
                        </Badge>
                        {row.isLateChange && (
                          <Badge variant="warning" className="ml-2">
                            late change
                          </Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </div>
    </AdminShell>
  );
}
