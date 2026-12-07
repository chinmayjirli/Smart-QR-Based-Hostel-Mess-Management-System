"use client";

import React, { useEffect, useState } from "react";
import { MealType } from "@prisma/client";
import { AppShell } from "@/components/layout/app-shell";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface CachedMenuPayload {
  startDate: string;
  endDate: string;
  days: Array<{
    mealDate: string;
    meals: Array<{
      mealType: MealType;
      dishes: string[];
      isPublished: boolean;
      isMealClosed: boolean;
    }>;
  }>;
}

const STORAGE_KEY = "mess_offline_menu_v1";

export default function MenuOfflineFallbackPage() {
  const [menu, setMenu] = useState<CachedMenuPayload | null>(null);
  const [fromLocalCache, setFromLocalCache] = useState(false);

  useEffect(() => {
    const cachedRaw = window.localStorage.getItem(STORAGE_KEY);
    if (cachedRaw) {
      try {
        setMenu(JSON.parse(cachedRaw) as CachedMenuPayload);
        setFromLocalCache(true);
      } catch {
        // ignore corrupt cache
      }
    }

    fetch("/api/public/menu-cache")
      .then(async (res) => {
        if (!res.ok) return;
        const json = (await res.json()) as CachedMenuPayload;
        setMenu(json);
        setFromLocalCache(false);
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(json));
      })
      .catch(() => undefined);
  }, []);

  return (
    <AppShell
      navLinks={[
        { href: "/", label: "Home" },
        { href: "/login", label: "Login" },
      ]}
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">
              Cached Veg Menu (Downtime Fallback)
            </h1>
            <p className="text-sm text-muted-foreground">
              Available offline or during maintenance using edge &amp; browser caching.
            </p>
          </div>
          <Badge variant={fromLocalCache ? "warning" : "success"}>
            {fromLocalCache ? "Showing Local Offline Snapshot" : "Synced Edge Cache"}
          </Badge>
        </div>

        {!menu ? (
          <Alert variant="warning">
            No cached menu snapshot is stored in this browser yet. Open this page once while online
            to cache the 14-day veg menu.
          </Alert>
        ) : (
          <div className="grid gap-4">
            {menu.days.map((day) => (
              <Card key={day.mealDate}>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">{day.mealDate}</CardTitle>
                  <CardDescription>14-day cached rotating mess schedule</CardDescription>
                </CardHeader>
                <CardContent className="grid gap-3 sm:grid-cols-3 text-xs">
                  {day.meals.map((m) => (
                    <div key={m.mealType} className="rounded border p-2">
                      <strong>{m.mealType}</strong>
                      <p className="mt-1 text-muted-foreground">
                        {m.isMealClosed
                          ? "Closed"
                          : m.isPublished
                            ? m.dishes.join(", ")
                            : "menu not published"}
                      </p>
                    </div>
                  ))}
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
