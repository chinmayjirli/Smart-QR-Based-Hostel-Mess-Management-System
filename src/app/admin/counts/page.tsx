"use client";

import React, { useCallback, useEffect, useState } from "react";
import { MealType } from "@prisma/client";
import { AdminShell } from "@/components/layout/admin-shell";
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
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Meal Counts &amp; Daily List</h1>
            <p className="text-sm text-muted-foreground">
              Snapshots lock at the IST cut-off; admin late changes are tracked separately.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Input
              type="date"
              className="w-40"
              value={mealDate}
              onChange={(e) => setMealDate(e.target.value)}
            />
            <select
              className="flex h-10 rounded-md border border-input bg-background px-3 text-sm"
              value={mealType}
              onChange={(e) => setMealType(e.target.value as MealType)}
            >
              <option value={MealType.BREAKFAST}>Breakfast</option>
              <option value={MealType.LUNCH}>Lunch</option>
              <option value={MealType.DINNER}>Dinner</option>
            </select>
            <a
              href={`/api/admin/counts/evening-list?mealDate=${mealDate}`}
              className="inline-flex h-10 items-center rounded-md border bg-background px-3 text-xs font-medium hover:bg-accent"
            >
              Download Offline List (CSV)
            </a>
          </div>
        </div>

        {summary && (
          <div className="grid gap-4 sm:grid-cols-4">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Snapshot Status</CardDescription>
                <CardTitle className="text-lg">
                  <Badge variant={summary.isLocked ? "success" : "warning"}>
                    {summary.isLocked ? "Locked at Cut-off" : "Live (Pre-Cut-off)"}
                  </Badge>
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Eligible: {summary.eligibleCount} &middot; Cancelled: {summary.cancelledCount}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Prep Count</CardDescription>
                <CardTitle className="text-2xl">{summary.prepCount}</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Guests: {summary.prebookedGuests} + Walk-in buffer: {summary.walkInBuffer}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Late Changes (Post-Cut-off)</CardDescription>
                <CardTitle className="text-lg">
                  +{summary.lateAdditions} / -{summary.lateCancellations}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Logged separately from locked snapshot
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Effective Serve Total</CardDescription>
                <CardTitle className="text-2xl">{summary.effectiveServeCount}</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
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
            <div className="overflow-x-auto">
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
