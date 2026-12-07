"use client";

import React, { useEffect, useState } from "react";
import { MealType } from "@prisma/client";
import { StudentShell } from "@/components/layout/student-shell";
import { nowIst, toIstDateString } from "@/lib/time/ist";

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
    isPublished: boolean;
    isMealClosed: boolean;
    closedReason: string | null;
  }>;
}

function formatDayShort(isoDate: string): { weekday: string; dayNum: string } {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  const weekday = dt.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
  return { weekday, dayNum: String(d) };
}

function resolveServingMeal(minutes: number): MealType | null {
  if (minutes >= 450 && minutes <= 630) return MealType.BREAKFAST;
  if (minutes >= 750 && minutes <= 900) return MealType.LUNCH;
  if (minutes >= 1200 && minutes <= 1290) return MealType.DINNER;
  return null;
}

export default function StudentMenuPage() {
  const [days, setDays] = useState<MenuDayDto[]>([]);
  const [selectedDate, setSelectedDate] = useState<string>(() => toIstDateString());
  const [weekOffset, setWeekOffset] = useState<number>(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/student/menu?days=28")
      .then((res) => res.json())
      .then((json: { days?: MenuDayDto[] }) => {
        const loaded = json.days ?? [];
        setDays(loaded);
        if (loaded[0]) setSelectedDate(loaded[0].mealDate);
      })
      .finally(() => setLoading(false));
  }, []);

  const visibleDays = days.slice(weekOffset * 7, weekOffset * 7 + 7);
  const currentDay = days.find((d) => d.mealDate === selectedDate) ?? visibleDays[0] ?? days[0];
  const ist = nowIst();
  const isToday = selectedDate === toIstDateString();
  const servingNow = isToday ? resolveServingMeal(ist.minutesOfDay) : null;

  const getMeal = (type: MealType) => currentDay?.meals.find((m) => m.mealType === type);

  return (
    <StudentShell
      approved
      mobileBg="/images/menu-mobile-bg.png"
      desktopBg="/images/menu-desktop-bg.png"
    >
      <div className="flex flex-col gap-gutter-md lg:gap-gutter-lg">
        {/* Hero Menu Header & Day Selector Bar */}
        <section className="bg-light-surface border border-light-outline-variant rounded-md p-gutter-md lg:p-gutter-lg shadow-sm flex flex-col gap-gutter-sm lg:gap-gutter-md animate-surface-enter">
          <div className="flex flex-wrap items-center justify-between gap-gutter-sm lg:gap-gutter-md">
            <div className="flex flex-col gap-gutter-xs">
              <h1 className="font-display text-display-lg-mobile lg:text-display-lg text-light-on-surface">
                Weekly &amp; 14-Day Rotating Menu
              </h1>
              <p className="font-body text-body-md lg:text-body-lg text-light-on-surface-variant">
                {selectedDate}
                {currentDay?.rotationWeek
                  ? ` · Rotation Week ${currentDay.rotationWeek} (Cycle Week ${currentDay.cycleWeek})`
                  : ""}
                {" · "}
                {isToday ? "Today's Kitchen Plan" : "Upcoming Kitchen Plan"}
              </p>
            </div>
            <span className="font-label text-label-sm lg:text-label-md px-2.5 lg:px-3 py-1 lg:py-1.5 rounded-full bg-light-success-container text-light-on-success-container shrink-0">
              100% Veg
            </span>
          </div>

          {/* 4-Week Calendar Window Selector */}
          {days.length > 7 && (
            <div className="flex flex-wrap gap-1.5">
              {[0, 1, 2, 3].map((idx) => {
                const slice = days.slice(idx * 7, idx * 7 + 7);
                if (slice.length === 0) return null;
                const active = weekOffset === idx;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      setWeekOffset(idx);
                      if (slice[0]) setSelectedDate(slice[0].mealDate);
                    }}
                    className={
                      active
                        ? "px-2.5 py-1 rounded font-label text-label-sm bg-light-primary text-light-on-primary shadow-sm"
                        : "px-2.5 py-1 rounded font-label text-label-sm bg-light-surface-subtle text-light-on-surface-variant border border-light-outline-variant hover:text-light-on-surface"
                    }
                  >
                    {idx === 0 ? "Current 7 Days" : `Days ${idx * 7 + 1}–${idx * 7 + slice.length}`}
                  </button>
                );
              })}
            </div>
          )}

          {/* 7-Day Date Selector */}
          <div
            role="tablist"
            aria-label="Select day of week"
            className="grid grid-cols-7 gap-1 pt-gutter-xs lg:pt-gutter-sm border-t border-light-outline-variant"
          >
            {visibleDays.map((d) => {
              const { weekday, dayNum } = formatDayShort(d.mealDate);
              const active = d.mealDate === selectedDate;
              return (
                <button
                  key={d.mealDate}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSelectedDate(d.mealDate)}
                  className={
                    active
                      ? "flex flex-col items-center py-1.5 lg:py-2 rounded font-label bg-light-primary text-light-on-primary shadow-sm"
                      : "flex flex-col items-center py-1.5 lg:py-2 rounded font-label text-light-on-surface-variant hover:bg-light-surface-subtle"
                  }
                >
                  <span className="text-label-sm">{weekday}</span>
                  <span className="text-label-md tabular-nums">{dayNum}</span>
                </button>
              );
            })}
          </div>
        </section>

        {loading ? (
          <div className="bg-light-surface border border-light-outline-variant rounded-md p-gutter-lg text-center font-body text-body-md text-light-on-surface-variant">
            Loading weekly menu...
          </div>
        ) : (
          /* 3-Column Meal Cards: Breakfast, Lunch, Dinner */
          <section className="grid grid-cols-1 lg:grid-cols-3 gap-gutter-md lg:gap-gutter-lg items-stretch">
            {[
              {
                type: MealType.BREAKFAST,
                title: "Breakfast",
                time: "7:30 – 10:30 AM",
                icon: "bakery_dining",
              },
              {
                type: MealType.LUNCH,
                title: "Lunch",
                time: "12:30 – 3:00 PM",
                icon: "lunch_dining",
              },
              {
                type: MealType.DINNER,
                title: "Dinner",
                time: "8:00 – 9:30 PM",
                icon: "dinner_dining",
              },
            ].map((slot) => {
              const meal = getMeal(slot.type);
              const isServing = servingNow === slot.type && !meal?.isMealClosed;
              return (
                <article
                  key={slot.type}
                  className={`bg-light-surface rounded-md p-gutter-md lg:p-gutter-lg shadow-sm flex flex-col justify-between gap-gutter-xs lg:gap-gutter-md ${
                    isServing
                      ? "border-2 border-light-success"
                      : "border border-light-outline-variant"
                  }`}
                >
                  <header className="flex items-center justify-between gap-gutter-sm border-b border-light-outline-variant pb-gutter-xs lg:pb-gutter-sm">
                    <div className="flex items-center gap-gutter-xs">
                      <span
                        className={`material-symbols-outlined text-body-lg ${
                          isServing
                            ? "text-light-success"
                            : slot.type === MealType.DINNER
                              ? "text-light-primary"
                              : "text-light-on-surface-variant"
                        }`}
                        aria-hidden="true"
                      >
                        {slot.icon}
                      </span>
                      <h2 className="font-label text-label-lg lg:font-headline lg:text-headline-sm text-light-on-surface">
                        {slot.title}
                      </h2>
                    </div>

                    {meal?.isMealClosed ? (
                      <span className="font-label text-label-sm px-2.5 py-0.5 rounded-full bg-light-error-container text-light-on-error-container">
                        Closed
                      </span>
                    ) : isServing ? (
                      <span className="font-label text-label-sm px-2.5 py-0.5 rounded-full bg-light-success text-light-on-success">
                        Serving Now
                      </span>
                    ) : (
                      <span className="font-mono text-mono-md lg:font-label lg:text-label-md text-light-on-surface-variant tabular-nums">
                        {slot.time}
                      </span>
                    )}
                  </header>

                  <ul className="grid grid-cols-2 lg:grid-cols-1 gap-gutter-xs pt-1 flex-1">
                    {meal?.isMealClosed ? (
                      <li className="col-span-2 px-3 py-2.5 rounded bg-light-error-container font-body text-body-md text-light-on-error-container">
                        {meal.closedReason ?? "Closed by mess admin"}
                      </li>
                    ) : meal?.isPublished && meal.dishes.length > 0 ? (
                      meal.dishes.map((dish, idx) => (
                        <li
                          key={idx}
                          className={`px-2.5 lg:px-3 py-1.5 lg:py-2.5 rounded font-body text-body-md flex items-center justify-between ${
                            isServing
                              ? "bg-light-success-container text-light-on-success-container"
                              : "bg-light-surface-subtle lg:border lg:border-light-outline-variant text-light-on-surface"
                          }`}
                        >
                          <span>{dish}</span>
                        </li>
                      ))
                    ) : (
                      <li className="col-span-2 px-3 py-2.5 rounded bg-light-surface-subtle font-body text-body-md text-light-on-surface-variant">
                        Menu not published yet
                      </li>
                    )}
                  </ul>
                </article>
              );
            })}
          </section>
        )}

        {/* Sides & Beverages */}
        <section className="bg-light-surface border border-light-outline-variant rounded-md p-gutter-md lg:p-gutter-lg shadow-sm flex flex-col gap-gutter-xs">
          <div className="flex items-center justify-between gap-gutter-sm">
            <div className="flex items-center gap-gutter-xs">
              <span
                className="material-symbols-outlined text-body-lg text-light-primary"
                aria-hidden="true"
              >
                local_cafe
              </span>
              <h2 className="font-label text-label-lg text-light-on-surface">
                Sides &amp; Beverages
              </h2>
            </div>
            <span className="font-label text-label-sm text-light-on-surface-variant">
              Self-Serve Counter
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {["Masala Chaas", "Fresh Salad", "Pickle", "Green Chutney"].map((item) => (
              <span
                key={item}
                className="px-2.5 py-1 rounded-full bg-light-surface-subtle border border-light-outline-variant font-body text-body-sm text-light-on-surface"
              >
                {item}
              </span>
            ))}
          </div>
        </section>
      </div>
    </StudentShell>
  );
}
