"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { MealType } from "@prisma/client";
import { AdminShell } from "@/components/layout/admin-shell";
import { RealtimeBridge } from "@/components/realtime/realtime-provider";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { resolveDishThumbnail } from "@/lib/menu/dish-images";
import { toIstDateString } from "@/lib/time/ist";

interface MenuDayDto {
  mealDate: string;
  dayName?: string;
  cycleDayNumber?: number;
  cycleWeek?: 1 | 2;
  rotationWeek?: 1 | 2 | 3 | 4;
  meals: Array<{
    mealType: MealType;
    source: string;
    dishes: string[];
    isMealClosed: boolean;
  }>;
}

interface CycleEntryDto {
  dayIndex: number;
  mealType: MealType;
  dishes: string[];
  anchorDate: string;
  cycleLength: number;
}

const CYCLE_DAY_LABELS = [
  "Week 1 · Monday",
  "Week 1 · Tuesday",
  "Week 1 · Wednesday",
  "Week 1 · Thursday",
  "Week 1 · Friday",
  "Week 1 · Saturday",
  "Week 1 · Sunday",
  "Week 2 · Monday",
  "Week 2 · Tuesday",
  "Week 2 · Wednesday",
  "Week 2 · Thursday",
  "Week 2 · Friday",
  "Week 2 · Saturday",
  "Week 2 · Sunday",
] as const;

export default function AdminMenuPage() {
  const [days, setDays] = useState<MenuDayDto[]>([]);
  const [cycleAnchor, setCycleAnchor] = useState("2026-01-05");
  const [cycleLength, setCycleLength] = useState(14);
  const [cycleEntries, setCycleEntries] = useState<CycleEntryDto[]>([]);
  const [loadingMenu, setLoadingMenu] = useState(true);
  const [saving, setSaving] = useState(false);

  const [mealDate, setMealDate] = useState(() => toIstDateString());
  const [mealType, setMealType] = useState<MealType>(MealType.LUNCH);
  const [dishesText, setDishesText] = useState("Rice, Chapati, Dal Tadka, Cabbage Palya, Rasam");
  const [closeReason, setCloseReason] = useState("");

  const [tplDay, setTplDay] = useState(1);
  const [tplMeal, setTplMeal] = useState<MealType>(MealType.BREAKFAST);
  const [tplDishes, setTplDishes] = useState("Idli, Sambar, Coconut Chutney");

  const [editCycleDay, setEditCycleDay] = useState(0);
  const [editCycleMeal, setEditCycleMeal] = useState<MealType>(MealType.BREAKFAST);
  const [editCycleDishes, setEditCycleDishes] = useState("Idli, Sambar, Coconut Chutney");

  const [activeCycleWeekTab, setActiveCycleWeekTab] = useState<1 | 2>(1);
  const [calendarWeekIdx, setCalendarWeekIdx] = useState<0 | 1 | 2 | 3>(0);

  const [warning, setWarning] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadMenu = useCallback(async () => {
    setLoadingMenu(true);
    try {
      const res = await fetch("/api/admin/menu?days=28", { cache: "no-store" });
      const json = (await res.json()) as {
        days?: MenuDayDto[];
        cycle?: { anchorDate?: string; cycleLength?: number; entries?: CycleEntryDto[] };
        error?: { message: string };
      };
      if (!res.ok) {
        setError(json.error?.message ?? "Failed to load menu data.");
        return;
      }
      setDays(json.days ?? []);
      if (json.cycle?.anchorDate) setCycleAnchor(json.cycle.anchorDate);
      if (json.cycle?.cycleLength) setCycleLength(json.cycle.cycleLength);
      setCycleEntries(json.cycle?.entries ?? []);
    } catch {
      setError("Network error while loading menu schedule.");
    } finally {
      setLoadingMenu(false);
    }
  }, []);

  useEffect(() => {
    void loadMenu();
  }, [loadMenu]);

  useEffect(() => {
    const hit = cycleEntries.find(
      (e) => e.dayIndex === editCycleDay && e.mealType === editCycleMeal
    );
    if (hit) {
      setEditCycleDishes(hit.dishes.join(", "));
    }
  }, [cycleEntries, editCycleDay, editCycleMeal]);

  const handleSaveDaily = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setWarning(null);
    setMessage(null);
    setSaving(true);
    try {
      const dishes = dishesText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await fetch("/api/admin/menu/daily", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mealDate, mealType, dishes }),
      });
      const json = (await res.json()) as { warning?: string | null; error?: { message: string } };
      if (!res.ok) return setError(json.error?.message ?? "Failed to update daily menu.");
      if (json.warning) setWarning(json.warning);
      setMessage(`Daily menu updated for ${mealDate} ${mealType}.`);
      await loadMenu();
    } finally {
      setSaving(false);
    }
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setSaving(true);
    try {
      const dishes = tplDishes
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await fetch("/api/admin/menu/template", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dayOfWeek: tplDay, mealType: tplMeal, dishes }),
      });
      const json = (await res.json()) as { error?: { message: string } };
      if (!res.ok) return setError(json.error?.message ?? "Failed to save template.");
      setMessage("Weekly template updated.");
      await loadMenu();
    } finally {
      setSaving(false);
    }
  };

  const handleSaveCycleEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setSaving(true);
    try {
      const updatedDishes = editCycleDishes
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (updatedDishes.length === 0) {
        setError("Enter at least one dish name.");
        return;
      }

      const nextEntriesMap = new Map<
        string,
        { dayIndex: number; mealType: MealType; dishes: string[] }
      >();
      for (const existing of cycleEntries) {
        nextEntriesMap.set(`${existing.dayIndex}:${existing.mealType}`, {
          dayIndex: existing.dayIndex,
          mealType: existing.mealType,
          dishes: existing.dishes,
        });
      }
      nextEntriesMap.set(`${editCycleDay}:${editCycleMeal}`, {
        dayIndex: editCycleDay,
        mealType: editCycleMeal,
        dishes: updatedDishes,
      });

      const res = await fetch("/api/admin/menu/cycle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cycleLength: Math.max(cycleLength, 14),
          anchorDate: cycleAnchor,
          entries: Array.from(nextEntriesMap.values()),
        }),
      });
      const json = (await res.json()) as { error?: { message: string } };
      if (!res.ok) return setError(json.error?.message ?? "Failed to save 14-day cycle entry.");
      setMessage(
        `Saved ${CYCLE_DAY_LABELS[editCycleDay] ?? `Day ${editCycleDay + 1}`} ${editCycleMeal} in the 14-day cycle.`
      );
      await loadMenu();
    } finally {
      setSaving(false);
    }
  };

  const handleCloseMeal = async () => {
    if (!closeReason.trim()) {
      setError("Enter a closure reason first.");
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const res = await fetch("/api/admin/menu/close-meal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mealDate, mealType, reason: closeReason }),
      });
      const json = (await res.json()) as { closedCount?: number; error?: { message: string } };
      if (!res.ok) return setError(json.error?.message ?? "Could not close meal.");
      setMessage(`Meal closed for everyone. ${json.closedCount ?? 0} student(s) credited.`);
      await loadMenu();
    } finally {
      setSaving(false);
    }
  };

  const handleReopenMeal = async () => {
    setError(null);
    setSaving(true);
    try {
      const res = await fetch("/api/admin/menu/reopen-meal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mealDate,
          mealType,
          reason: closeReason.trim() || "Reopened by admin",
        }),
      });
      const json = (await res.json()) as { error?: { message: string } };
      if (!res.ok) return setError(json.error?.message ?? "Could not reopen meal.");
      setMessage(`Reopened ${mealDate} ${mealType}.`);
      await loadMenu();
    } finally {
      setSaving(false);
    }
  };

  const cycleDaysForWeek = useMemo(() => {
    const startIdx = activeCycleWeekTab === 1 ? 0 : 7;
    return Array.from({ length: 7 }, (_, offset) => {
      const dayIndex = startIdx + offset;
      const getDishes = (meal: MealType) =>
        cycleEntries.find((e) => e.dayIndex === dayIndex && e.mealType === meal)?.dishes ?? [];
      return {
        dayIndex,
        label: CYCLE_DAY_LABELS[dayIndex] ?? `Day ${dayIndex + 1}`,
        breakfast: getDishes(MealType.BREAKFAST),
        lunch: getDishes(MealType.LUNCH),
        dinner: getDishes(MealType.DINNER),
      };
    });
  }, [activeCycleWeekTab, cycleEntries]);

  const calendarSlice = days.slice(calendarWeekIdx * 7, calendarWeekIdx * 7 + 7);

  return (
    <AdminShell>
      <RealtimeBridge
        events={[
          "menu.daily_updated",
          "menu.template_updated",
          "menu.cycle_updated",
          "meal.closed",
          "meal.reopened",
        ]}
        onEvent={() => void loadMenu()}
        onResync={() => void loadMenu()}
      />
      <div className="space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-light-outline-variant pb-4">
          <div>
            <h1 className="font-headline text-2xl font-bold tracking-tight text-light-on-surface sm:text-3xl">
              Veg Menu Management
            </h1>
            <p className="font-body text-sm text-light-on-surface-variant">
              Manage the finalized 14-day rotating menu (Week 1 &amp; Week 2 repeat into Weeks 3
              &amp; 4), publish daily overrides, or handle emergency closures.
            </p>
          </div>
          <span className="rounded-full bg-light-success-container px-3 py-1 font-label text-xs font-semibold text-light-on-success-container">
            100% Pure Veg Kitchen · {cycleLength}-Day Cycle
          </span>
        </header>
        {error && <Alert variant="destructive">{error}</Alert>}
        {warning && <Alert variant="warning">{warning}</Alert>}
        {message && <Alert variant="success">{message}</Alert>}

        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Daily Menu Override &amp; Meal Closure</CardTitle>
              <CardDescription>
                Overrides weekly template and repeating 14-day cycle.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <form onSubmit={handleSaveDaily} className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <Input
                    type="date"
                    value={mealDate}
                    onChange={(e) => setMealDate(e.target.value)}
                    required
                  />
                  <select
                    className="flex h-10 rounded-md border border-input bg-background px-2 text-sm"
                    value={mealType}
                    onChange={(e) => setMealType(e.target.value as MealType)}
                  >
                    <option value={MealType.BREAKFAST}>Breakfast</option>
                    <option value={MealType.LUNCH}>Lunch</option>
                    <option value={MealType.DINNER}>Dinner</option>
                  </select>
                </div>
                <div>
                  <Label>Veg Dishes (comma-separated)</Label>
                  <Input
                    value={dishesText}
                    onChange={(e) => setDishesText(e.target.value)}
                    required
                  />
                </div>
                <Button type="submit" disabled={saving}>
                  Publish Daily Menu
                </Button>
              </form>

              <div className="border-t pt-3 space-y-2">
                <Label>Emergency Close Meal for Everyone (grants refund credit)</Label>
                <div className="flex gap-2">
                  <Input
                    placeholder="Reason (e.g. Holiday / Maintenance)"
                    value={closeReason}
                    onChange={(e) => setCloseReason(e.target.value)}
                  />
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={saving}
                    onClick={handleCloseMeal}
                  >
                    Close Meal
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={saving}
                    onClick={handleReopenMeal}
                  >
                    Reopen
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">14-Day Cycle Editor</CardTitle>
              <CardDescription>
                Anchor: {cycleAnchor} · Edit Week 1 or Week 2 repeating entries in DB.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSaveCycleEntry} className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <select
                    aria-label="Cycle Day"
                    className="flex h-10 rounded-md border border-input bg-background px-2 text-sm"
                    value={editCycleDay}
                    onChange={(e) => setEditCycleDay(Number(e.target.value))}
                  >
                    {CYCLE_DAY_LABELS.map((label, idx) => (
                      <option key={label} value={idx}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Cycle Meal"
                    className="flex h-10 rounded-md border border-input bg-background px-2 text-sm"
                    value={editCycleMeal}
                    onChange={(e) => setEditCycleMeal(e.target.value as MealType)}
                  >
                    <option value={MealType.BREAKFAST}>Breakfast</option>
                    <option value={MealType.LUNCH}>Lunch</option>
                    <option value={MealType.DINNER}>Dinner</option>
                  </select>
                </div>
                <div>
                  <Label>Cycle Anchor Date (Monday recommended)</Label>
                  <Input
                    type="date"
                    value={cycleAnchor}
                    onChange={(e) => setCycleAnchor(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <Label>Veg Dishes (comma-separated)</Label>
                  <Input
                    value={editCycleDishes}
                    onChange={(e) => setEditCycleDishes(e.target.value)}
                    required
                  />
                </div>
                <Button type="submit" disabled={saving}>
                  Save 14-Day Cycle Slot
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Weekly Template Override</CardTitle>
              <CardDescription>
                Optional 7-day override (takes precedence over 14-day cycle when populated).
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSaveTemplate} className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <select
                    className="flex h-10 rounded-md border border-input bg-background px-2 text-sm"
                    value={tplDay}
                    onChange={(e) => setTplDay(Number(e.target.value))}
                  >
                    {[
                      "Sunday",
                      "Monday",
                      "Tuesday",
                      "Wednesday",
                      "Thursday",
                      "Friday",
                      "Saturday",
                    ].map((name, idx) => (
                      <option key={name} value={idx}>
                        {name}
                      </option>
                    ))}
                  </select>
                  <select
                    className="flex h-10 rounded-md border border-input bg-background px-2 text-sm"
                    value={tplMeal}
                    onChange={(e) => setTplMeal(e.target.value as MealType)}
                  >
                    <option value={MealType.BREAKFAST}>Breakfast</option>
                    <option value={MealType.LUNCH}>Lunch</option>
                    <option value={MealType.DINNER}>Dinner</option>
                  </select>
                </div>
                <div>
                  <Label>Veg Dishes (comma-separated)</Label>
                  <Input
                    value={tplDishes}
                    onChange={(e) => setTplDishes(e.target.value)}
                    required
                  />
                </div>
                <Button type="submit" variant="secondary" disabled={saving}>
                  Save Weekly Template
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>

        {/* Complete 14-Day Finalized Cycle Organized by Week 1 and Week 2 */}
        <Card>
          <CardHeader className="flex flex-wrap flex-row items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base">
                14-Day Master Menu (Week 1 &amp; Week 2 · Repeats in Weeks 3 &amp; 4)
              </CardTitle>
              <CardDescription>
                Loaded directly from PostgreSQL cycle records ({cycleEntries.length} entries). Click
                any meal to load it into the 14-Day Cycle Editor.
              </CardDescription>
            </div>
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant={activeCycleWeekTab === 1 ? "default" : "outline"}
                onClick={() => setActiveCycleWeekTab(1)}
              >
                Week 1 (Days 1–7)
              </Button>
              <Button
                type="button"
                size="sm"
                variant={activeCycleWeekTab === 2 ? "default" : "outline"}
                onClick={() => setActiveCycleWeekTab(2)}
              >
                Week 2 (Days 8–14)
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {loadingMenu ? (
              <p className="py-4 text-center text-sm text-muted-foreground">
                Loading 14-day cycle from database...
              </p>
            ) : cycleEntries.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">
                No 14-day cycle entries stored yet. Run database migrations or seed scripts.
              </p>
            ) : (
              cycleDaysForWeek.map((day) => (
                <div key={day.dayIndex} className="rounded-lg border p-3 text-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="font-semibold">
                      Day {day.dayIndex + 1} — {day.label}
                    </p>
                    <Badge variant="outline">
                      Repeats Week {activeCycleWeekTab === 1 ? "1 & 3" : "2 & 4"}
                    </Badge>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {[
                      { type: MealType.BREAKFAST, title: "Breakfast", items: day.breakfast },
                      { type: MealType.LUNCH, title: "Lunch", items: day.lunch },
                      { type: MealType.DINNER, title: "Dinner", items: day.dinner },
                    ].map((slot) => {
                      const thumb = resolveDishThumbnail(slot.items[0] ?? slot.title);
                      return (
                        <button
                          key={slot.type}
                          type="button"
                          onClick={() => {
                            setEditCycleDay(day.dayIndex);
                            setEditCycleMeal(slot.type);
                          }}
                          className="flex items-start gap-2.5 rounded-lg border border-light-outline-variant/60 bg-light-surface-subtle p-2.5 text-left transition hover:bg-muted"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={thumb.src}
                            alt={thumb.alt}
                            width={40}
                            height={40}
                            loading="lazy"
                            decoding="async"
                            className="h-10 w-10 shrink-0 rounded-md object-cover border border-light-outline-variant/60"
                          />
                          <div className="min-w-0">
                            <strong className="block text-light-on-surface">{slot.title}</strong>
                            <p className="mt-0.5 text-muted-foreground">
                              {slot.items.length > 0 ? slot.items.join(" + ") : "Not set"}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        {/* 4-Week Calendar Preview (28 Days) */}
        <Card>
          <CardHeader className="flex flex-wrap flex-row items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base">
                Repeating 4-Week Calendar Preview (28 Days)
              </CardTitle>
              <CardDescription>
                Shows effective dishes per date after applying daily overrides over the 14-day
                rotation.
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {([0, 1, 2, 3] as const).map((idx) => (
                <Button
                  key={idx}
                  type="button"
                  size="sm"
                  variant={calendarWeekIdx === idx ? "default" : "outline"}
                  onClick={() => setCalendarWeekIdx(idx)}
                >
                  Week {idx + 1} (Days {idx * 7 + 1}–{idx * 7 + 7})
                </Button>
              ))}
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {calendarSlice.map((d) => (
              <div key={d.mealDate} className="rounded-lg border p-3 text-xs space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold">
                    {d.mealDate} {d.dayName ? `(${d.dayName})` : ""}
                  </p>
                  {d.rotationWeek && (
                    <Badge variant="outline">
                      Rotation Week {d.rotationWeek} · Cycle Day {d.cycleDayNumber}
                    </Badge>
                  )}
                </div>
                <div className="grid gap-2 sm:grid-cols-3">
                  {d.meals.map((m) => {
                    const thumb = resolveDishThumbnail(m.dishes[0] ?? m.mealType);
                    return (
                      <div
                        key={m.mealType}
                        className="flex items-start gap-2.5 rounded-lg border border-light-outline-variant/60 bg-light-surface-subtle p-2.5"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={thumb.src}
                          alt={thumb.alt}
                          width={36}
                          height={36}
                          loading="lazy"
                          decoding="async"
                          className="h-9 w-9 shrink-0 rounded-md object-cover border border-light-outline-variant/60"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1">
                            <strong>{m.mealType}</strong>
                            <Badge variant={m.isMealClosed ? "destructive" : "outline"}>
                              {m.isMealClosed ? "CLOSED" : m.source}
                            </Badge>
                          </div>
                          <p className="mt-1 text-muted-foreground">
                            {m.dishes.length > 0 ? m.dishes.join(" + ") : "menu not published"}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </AdminShell>
  );
}
