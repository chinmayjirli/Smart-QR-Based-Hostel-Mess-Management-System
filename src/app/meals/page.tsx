"use client";

import React, { useCallback, useEffect, useState } from "react";
import { MealType } from "@prisma/client";
import { StudentShell } from "@/components/layout/student-shell";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatInr } from "@/lib/money/paise";
import { addIstDays, formatIstDateTime, toIstDateString } from "@/lib/time/ist";

interface MenuDayDto {
  mealDate: string;
  meals: Array<{
    mealType: MealType;
    source: string;
    dishes: string[];
    isPublished: boolean;
    isMealClosed: boolean;
    closedReason: string | null;
  }>;
}

interface UpcomingMealDto {
  mealDate: string;
  mealType: MealType;
  cutoffUtc: string;
  isCancelled: boolean;
  refundPaise: number;
}

export default function StudentMealsPage() {
  const [rangeDays, setRangeDays] = useState<1 | 7 | 30>(7);
  const [menuDays, setMenuDays] = useState<MenuDayDto[]>([]);
  const [upcomingMeals, setUpcomingMeals] = useState<UpcomingMealDto[]>([]);
  const [multiFrom, setMultiFrom] = useState(() => addIstDays(toIstDateString(), 1));
  const [multiTo, setMultiTo] = useState(() => addIstDays(toIstDateString(), 3));
  const [multiMeals, setMultiMeals] = useState<MealType[]>([
    MealType.BREAKFAST,
    MealType.LUNCH,
    MealType.DINNER,
  ]);
  const [ratingMeal, setRatingMeal] = useState<MealType>(MealType.LUNCH);
  const [ratingScore, setRatingScore] = useState(5);
  const [ratingComment, setRatingComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const [menuRes, mealsRes] = await Promise.all([
      fetch(`/api/student/menu?days=${rangeDays}`),
      fetch(`/api/student/meals?days=14`),
    ]);
    const menuJson = (await menuRes.json()) as { days?: MenuDayDto[] };
    const mealsJson = (await mealsRes.json()) as { meals?: UpcomingMealDto[] };
    setMenuDays(menuJson.days ?? []);
    setUpcomingMeals(mealsJson.meals ?? []);
  }, [rangeDays]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const cancelSingle = async (mealDate: string, meals: MealType[]) => {
    setError(null);
    setMessage(null);
    const res = await fetch("/api/student/cancellations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dates: [mealDate], meals }),
    });
    const json = (await res.json()) as { error?: { message: string } };
    if (!res.ok) return setError(json.error?.message ?? "Could not cancel.");
    setMessage(`Cancelled ${meals.join(", ")} on ${mealDate}.`);
    await loadData();
  };

  const uncancelSingle = async (mealDate: string, mealType: MealType) => {
    setError(null);
    setMessage(null);
    const res = await fetch("/api/student/cancellations/uncancel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mealDate, mealType }),
    });
    const json = (await res.json()) as { error?: { message: string } };
    if (!res.ok) return setError(json.error?.message ?? "Could not un-cancel.");
    setMessage(`Restored ${mealType} on ${mealDate}.`);
    await loadData();
  };

  const handleMultiDayCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    const dates: string[] = [];
    let cur = multiFrom;
    while (cur <= multiTo && dates.length < 31) {
      dates.push(cur);
      cur = addIstDays(cur, 1);
    }
    const res = await fetch("/api/student/cancellations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dates, meals: multiMeals }),
    });
    const json = (await res.json()) as {
      cancelled?: Array<{ mealDate: string }>;
      error?: { message: string };
    };
    if (!res.ok) return setError(json.error?.message ?? "Multi-day cancellation failed.");
    setMessage(`Cancelled ${json.cancelled?.length ?? 0} meal slots.`);
    await loadData();
  };

  const handleSubmitRating = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    const res = await fetch("/api/student/ratings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mealDate: toIstDateString(),
        mealType: ratingMeal,
        score: ratingScore,
        comment: ratingComment || undefined,
      }),
    });
    const json = (await res.json()) as { error?: { message: string } };
    if (!res.ok) return setError(json.error?.message ?? "Rating submission failed.");
    setMessage(`Saved your ${ratingScore}/5 rating for today's ${ratingMeal}.`);
    setRatingComment("");
  };

  const mealStatusMap = new Map(upcomingMeals.map((m) => [`${m.mealDate}:${m.mealType}`, m]));

  return (
    <StudentShell approved>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Veg Menu &amp; Cancellations</h1>
            <p className="text-sm text-muted-foreground">
              Cancel or un-cancel meals strictly before the 4-hour IST cut-off.
            </p>
          </div>
          <div className="flex gap-2">
            {([1, 7, 30] as const).map((d) => (
              <Button
                key={d}
                size="sm"
                variant={rangeDays === d ? "default" : "outline"}
                onClick={() => setRangeDays(d)}
              >
                {d === 1 ? "Today" : d === 7 ? "Week" : "Month (30d)"}
              </Button>
            ))}
          </div>
        </div>

        {error && <Alert variant="destructive">{error}</Alert>}
        {message && <Alert variant="success">{message}</Alert>}

        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Multi-Day Cancellation (Up to 30 Days Ahead)
            </CardTitle>
            <CardDescription>Going home? Cancel several future days at once.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleMultiDayCancel} className="grid gap-3 sm:grid-cols-4">
              <div>
                <Label>From (IST)</Label>
                <Input
                  type="date"
                  value={multiFrom}
                  onChange={(e) => setMultiFrom(e.target.value)}
                  required
                />
              </div>
              <div>
                <Label>To (IST)</Label>
                <Input
                  type="date"
                  value={multiTo}
                  onChange={(e) => setMultiTo(e.target.value)}
                  required
                />
              </div>
              <div className="flex flex-wrap items-center gap-3 pt-5 text-xs">
                {[MealType.BREAKFAST, MealType.LUNCH, MealType.DINNER].map((m) => (
                  <label key={m} className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={multiMeals.includes(m)}
                      onChange={(e) =>
                        setMultiMeals((prev) =>
                          e.target.checked ? [...prev, m] : prev.filter((x) => x !== m)
                        )
                      }
                    />
                    {m}
                  </label>
                ))}
              </div>
              <div className="flex items-end">
                <Button type="submit" size="sm">
                  Cancel Selected Range
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <div className="grid gap-4">
          {menuDays.map((day) => (
            <Card key={day.mealDate}>
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="text-base">{day.mealDate} (IST)</CardTitle>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      cancelSingle(day.mealDate, [
                        MealType.BREAKFAST,
                        MealType.LUNCH,
                        MealType.DINNER,
                      ])
                    }
                  >
                    Cancel Whole Day
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="grid gap-3 sm:grid-cols-3">
                {day.meals.map((meal) => {
                  const status = mealStatusMap.get(`${day.mealDate}:${meal.mealType}`);
                  return (
                    <div key={meal.mealType} className="rounded-lg border p-3 text-sm space-y-2">
                      <div className="flex items-center justify-between">
                        <strong>{meal.mealType}</strong>
                        {meal.isMealClosed ? (
                          <Badge variant="destructive">Closed</Badge>
                        ) : status?.isCancelled ? (
                          <Badge variant="warning">
                            Cancelled (+{formatInr(status.refundPaise)})
                          </Badge>
                        ) : (
                          <Badge variant="outline">{meal.source}</Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {meal.isMealClosed
                          ? `Meal closed: ${meal.closedReason ?? "Admin closure"}`
                          : meal.isPublished
                            ? meal.dishes.join(", ")
                            : "menu not published"}
                      </p>
                      {status && (
                        <p className="text-[11px] text-muted-foreground">
                          Cut-off: {formatIstDateTime(new Date(status.cutoffUtc))}
                        </p>
                      )}
                      {!meal.isMealClosed && (
                        <div className="pt-1">
                          {status?.isCancelled ? (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => uncancelSingle(day.mealDate, meal.mealType)}
                            >
                              Un-cancel
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => cancelSingle(day.mealDate, [meal.mealType])}
                            >
                              Cancel {meal.mealType}
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          ))}
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Rate Today&apos;s Meal</CardTitle>
            <CardDescription>Share feedback (1-5 stars) visible in admin reports.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmitRating} className="grid gap-3 sm:grid-cols-4">
              <select
                className="h-10 rounded-md border border-input bg-background px-2 text-sm"
                value={ratingMeal}
                onChange={(e) => setRatingMeal(e.target.value as MealType)}
              >
                <option value={MealType.BREAKFAST}>Breakfast</option>
                <option value={MealType.LUNCH}>Lunch</option>
                <option value={MealType.DINNER}>Dinner</option>
              </select>
              <select
                className="h-10 rounded-md border border-input bg-background px-2 text-sm"
                value={ratingScore}
                onChange={(e) => setRatingScore(Number(e.target.value))}
              >
                {[5, 4, 3, 2, 1].map((n) => (
                  <option key={n} value={n}>
                    {n} Star{n > 1 ? "s" : ""}
                  </option>
                ))}
              </select>
              <Input
                placeholder="Optional comment..."
                value={ratingComment}
                onChange={(e) => setRatingComment(e.target.value)}
              />
              <Button type="submit" size="sm">
                Submit Rating
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </StudentShell>
  );
}
