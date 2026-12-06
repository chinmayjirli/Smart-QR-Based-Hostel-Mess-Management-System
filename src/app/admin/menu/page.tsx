"use client";

import React, { useCallback, useEffect, useState } from "react";
import { MealType } from "@prisma/client";
import { AdminShell } from "@/components/layout/admin-shell";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toIstDateString } from "@/lib/time/ist";

interface MenuDayDto {
  mealDate: string;
  meals: Array<{
    mealType: MealType;
    source: string;
    dishes: string[];
    isMealClosed: boolean;
  }>;
}

export default function AdminMenuPage() {
  const [days, setDays] = useState<MenuDayDto[]>([]);
  const [mealDate, setMealDate] = useState(() => toIstDateString());
  const [mealType, setMealType] = useState<MealType>(MealType.LUNCH);
  const [dishesText, setDishesText] = useState(
    "Chapati, Dal Tadka, Jeera Rice, Paneer Butter Masala"
  );
  const [closeReason, setCloseReason] = useState("");

  const [tplDay, setTplDay] = useState(1);
  const [tplMeal, setTplMeal] = useState<MealType>(MealType.BREAKFAST);
  const [tplDishes, setTplDishes] = useState("Idli, Vada, Sambar, Chutney");

  const [warning, setWarning] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadMenu = useCallback(async () => {
    const res = await fetch(`/api/admin/menu?days=7`);
    const json = (await res.json()) as { days?: MenuDayDto[] };
    setDays(json.days ?? []);
  }, []);

  useEffect(() => {
    void loadMenu();
  }, [loadMenu]);

  const handleSaveDaily = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setWarning(null);
    setMessage(null);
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
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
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
  };

  const handleCloseMeal = async () => {
    if (!closeReason.trim()) {
      setError("Enter a closure reason first.");
      return;
    }
    setError(null);
    const res = await fetch("/api/admin/menu/close-meal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mealDate, mealType, reason: closeReason }),
    });
    const json = (await res.json()) as { closedCount?: number; error?: { message: string } };
    if (!res.ok) return setError(json.error?.message ?? "Could not close meal.");
    setMessage(`Meal closed for everyone. ${json.closedCount ?? 0} student(s) credited.`);
    await loadMenu();
  };

  return (
    <AdminShell>
      <div className="space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-light-outline-variant pb-4">
          <div>
            <h1 className="font-headline text-2xl font-bold tracking-tight text-light-on-surface sm:text-3xl">
              Veg Menu Management
            </h1>
            <p className="font-body text-sm text-light-on-surface-variant">
              Publish daily veg dishes, configure weekly templates, or handle emergency meal
              closures.
            </p>
          </div>
          <span className="rounded-full bg-light-success-container px-3 py-1 font-label text-xs font-semibold text-light-on-success-container">
            100% Pure Veg Kitchen
          </span>
        </header>
        {error && <Alert variant="destructive">{error}</Alert>}
        {warning && <Alert variant="warning">{warning}</Alert>}
        {message && <Alert variant="success">{message}</Alert>}

        <div className="grid gap-6 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Daily Menu Override &amp; Meal Closure</CardTitle>
              <CardDescription>Overrides weekly template and repeating cycle.</CardDescription>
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
                <Button type="submit">Publish Daily Menu</Button>
              </form>

              <div className="border-t pt-3 space-y-2">
                <Label>Emergency Close Meal for Everyone (grants refund credit)</Label>
                <div className="flex gap-2">
                  <Input
                    placeholder="Reason (e.g. Holiday / Maintenance)"
                    value={closeReason}
                    onChange={(e) => setCloseReason(e.target.value)}
                  />
                  <Button type="button" variant="destructive" onClick={handleCloseMeal}>
                    Close Meal
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Weekly Template</CardTitle>
              <CardDescription>Used when no daily override exists.</CardDescription>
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
                <Button type="submit" variant="secondary">
                  Save Weekly Template
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Upcoming 7 Days Effective Menu</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {days.map((d) => (
              <div key={d.mealDate} className="rounded-lg border p-3 text-xs space-y-1">
                <p className="font-semibold">{d.mealDate}</p>
                <div className="grid gap-2 sm:grid-cols-3">
                  {d.meals.map((m) => (
                    <div key={m.mealType} className="rounded bg-muted/40 p-2">
                      <div className="flex items-center justify-between">
                        <strong>{m.mealType}</strong>
                        <Badge variant={m.isMealClosed ? "destructive" : "outline"}>
                          {m.isMealClosed ? "CLOSED" : m.source}
                        </Badge>
                      </div>
                      <p className="mt-1 text-muted-foreground">
                        {m.dishes.length > 0 ? m.dishes.join(", ") : "menu not published"}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </AdminShell>
  );
}
