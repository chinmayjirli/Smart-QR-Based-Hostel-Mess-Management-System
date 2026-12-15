"use client";

import React, { useEffect, useState } from "react";
import { MealType } from "@prisma/client";
import { AppShell } from "@/components/layout/app-shell";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PUBLIC_MENU_CACHE_KEY, readMenuSnapshot, saveMenuSnapshot } from "@/lib/pwa/offline-cache";
import { formatIstDateTime } from "@/lib/time/ist";

interface CachedMenuPayload {
  startDate?: string;
  endDate?: string;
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

export default function MenuOfflineFallbackPage() {
  const [menu, setMenu] = useState<CachedMenuPayload | null>(null);
  const [fromLocalCache, setFromLocalCache] = useState(false);
  const [cachedAt, setCachedAt] = useState<number | null>(null);

  useEffect(() => {
    const cached = readMenuSnapshot(PUBLIC_MENU_CACHE_KEY);
    if (cached) {
      setMenu(cached.menu);
      setFromLocalCache(true);
      setCachedAt(cached.cachedAt);
    }

    fetch("/api/public/menu-cache")
      .then(async (res) => {
        if (!res.ok) return;
        const json = (await res.json()) as CachedMenuPayload;
        const saved = saveMenuSnapshot(json, PUBLIC_MENU_CACHE_KEY);
        setMenu(saved.menu);
        setFromLocalCache(false);
        setCachedAt(saved.cachedAt);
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
            {fromLocalCache
              ? cachedAt
                ? `24h Offline Snapshot (${formatIstDateTime(new Date(cachedAt))})`
                : "Showing 24h Offline Snapshot"
              : "Synced 24h Cache"}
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
