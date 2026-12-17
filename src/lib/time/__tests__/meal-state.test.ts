import React from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { MealType } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LiveIstClock } from "@/components/time/live-ist-clock";
import { resolveDishThumbnail } from "@/lib/menu/dish-images";
import { istDateTimeToUtcDate } from "@/lib/time/ist";
import {
  DEFAULT_MEAL_WINDOWS,
  buildMealWindowsFromSchedules,
  formatLiveIstClock,
  resolveCurrentMealTarget,
} from "@/lib/time/meal-state";

describe("IST Time-Aware Meal State Engine", () => {
  it("resolves all 7 IST meal periods accurately, including pre-breakfast and post-dinner rollover", () => {
    const today = "2026-12-16";

    // 1. Before Breakfast (05:15 IST)
    const preBreakfast = resolveCurrentMealTarget(istDateTimeToUtcDate(today, 5 * 60 + 15));
    expect(preBreakfast.meal).toBe(MealType.BREAKFAST);
    expect(preBreakfast.mealDate).toBe("2026-12-16");
    expect(preBreakfast.label).toBe("Next: Breakfast");
    expect(preBreakfast.isActiveNow).toBe(false);
    expect(preBreakfast.isTomorrow).toBe(false);

    // 2. During Breakfast (09:00 IST)
    const duringBreakfast = resolveCurrentMealTarget(istDateTimeToUtcDate(today, 9 * 60));
    expect(duringBreakfast.meal).toBe(MealType.BREAKFAST);
    expect(duringBreakfast.label).toBe("Breakfast Active");
    expect(duringBreakfast.isActiveNow).toBe(true);
    expect(duringBreakfast.progressPct).toBe(50);

    // 3. Between Breakfast and Lunch (11:15 IST)
    const preLunch = resolveCurrentMealTarget(istDateTimeToUtcDate(today, 11 * 60 + 15));
    expect(preLunch.meal).toBe(MealType.LUNCH);
    expect(preLunch.label).toBe("Next: Lunch");
    expect(preLunch.isActiveNow).toBe(false);

    // 4. During Lunch (13:45 IST)
    const duringLunch = resolveCurrentMealTarget(istDateTimeToUtcDate(today, 13 * 60 + 45));
    expect(duringLunch.meal).toBe(MealType.LUNCH);
    expect(duringLunch.label).toBe("Lunch Active");
    expect(duringLunch.isActiveNow).toBe(true);
    expect(duringLunch.progressPct).toBe(50);

    // 5. Between Lunch and Dinner (17:00 IST)
    const preDinner = resolveCurrentMealTarget(istDateTimeToUtcDate(today, 17 * 60));
    expect(preDinner.meal).toBe(MealType.DINNER);
    expect(preDinner.label).toBe("Next: Dinner");
    expect(preDinner.isActiveNow).toBe(false);

    // 6. During Dinner (20:45 IST)
    const duringDinner = resolveCurrentMealTarget(istDateTimeToUtcDate(today, 20 * 60 + 45));
    expect(duringDinner.meal).toBe(MealType.DINNER);
    expect(duringDinner.label).toBe("Dinner Active");
    expect(duringDinner.isActiveNow).toBe(true);

    // 7. After Dinner ends (22:15 IST) -> Tomorrow's Breakfast at 7:30 AM IST
    const postDinner = resolveCurrentMealTarget(istDateTimeToUtcDate(today, 22 * 60 + 15));
    expect(postDinner.meal).toBe(MealType.BREAKFAST);
    expect(postDinner.mealDate).toBe("2026-12-17");
    expect(postDinner.label).toBe("Next: Tomorrow's Breakfast");
    expect(postDinner.startTimeLabel).toBe("7:30 AM IST");
    expect(postDinner.isActiveNow).toBe(false);
    expect(postDinner.isTomorrow).toBe(true);
  });

  it("handles IST midnight rollover cleanly even when UTC date lags behind IST", () => {
    // 2026-12-16 20:00:00 UTC === 2026-12-17 01:30:00 IST
    const utcEvening = new Date("2026-12-16T20:00:00.000Z");
    const resolved = resolveCurrentMealTarget(utcEvening);
    expect(resolved.todayIst).toBe("2026-12-17");
    expect(resolved.mealDate).toBe("2026-12-17");
    expect(resolved.meal).toBe(MealType.BREAKFAST);
    expect(resolved.label).toBe("Next: Breakfast");
    expect(formatLiveIstClock(utcEvening).toLowerCase()).toContain("1:30:00 am");
  });

  it("builds dynamic meal windows from schedules while ignoring malformed windows", () => {
    const today = "2026-12-16";
    const built = buildMealWindowsFromSchedules(
      [
        {
          mealDate: today,
          mealType: MealType.BREAKFAST,
          windowStartUtc: istDateTimeToUtcDate(today, 480).toISOString(),
          windowEndUtc: istDateTimeToUtcDate(today, 600).toISOString(),
        },
        {
          mealDate: today,
          mealType: MealType.LUNCH,
          // Invalid reversed window -> falls back to default Lunch
          windowStartUtc: istDateTimeToUtcDate(today, 900).toISOString(),
          windowEndUtc: istDateTimeToUtcDate(today, 750).toISOString(),
        },
      ],
      today
    );

    expect(built[0]).toEqual({ mealType: MealType.BREAKFAST, startMin: 480, endMin: 600 });
    expect(built[1]).toEqual(DEFAULT_MEAL_WINDOWS[1]);
    expect(built[2]).toEqual(DEFAULT_MEAL_WINDOWS[2]);
  });
});

describe("LiveIstClock", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it("ticks every second in IST and notifies only when the meal period transitions", () => {
    // Start 2 seconds before Breakfast starts (07:29:58 IST)
    const startUtc = new Date(istDateTimeToUtcDate("2026-12-16", 7 * 60 + 29).getTime() + 58_000);
    vi.setSystemTime(startUtc);
    const onMealPeriodChange = vi.fn();

    const { unmount } = render(React.createElement(LiveIstClock, { onMealPeriodChange }));
    expect(screen.getByTestId("live-ist-clock").textContent?.toLowerCase()).toContain("7:29:58 am");
    expect(onMealPeriodChange).not.toHaveBeenCalled();

    // +1s -> 07:29:59 IST (still pre-breakfast)
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByTestId("live-ist-clock").textContent?.toLowerCase()).toContain("7:29:59 am");
    expect(onMealPeriodChange).not.toHaveBeenCalled();

    // +1s -> 07:30:00 IST (Breakfast Active period boundary)
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByTestId("live-ist-clock").textContent?.toLowerCase()).toContain("7:30:00 am");
    expect(onMealPeriodChange).toHaveBeenCalledTimes(1);
    expect(onMealPeriodChange).toHaveBeenCalledWith("2026-12-16:BREAKFAST:ACTIVE");

    unmount();
  });
});

describe("Dish Thumbnail Mapper", () => {
  it("maps core Indian vegetarian hostel dishes to local WebP thumbnails", () => {
    expect(resolveDishThumbnail("Masala Dosa").src).toBe("/images/dishes/dosa.webp");
    expect(resolveDishThumbnail("Idli + Medu Vada").src).toBe("/images/dishes/idli.webp");
    expect(resolveDishThumbnail("Avalakki (Poha)").src).toBe("/images/dishes/poha-upma.webp");
    expect(resolveDishThumbnail("Chapati").src).toBe("/images/dishes/chapati.webp");
    expect(resolveDishThumbnail("Veg Biryani").src).toBe("/images/dishes/pulao-rice.webp");
    expect(resolveDishThumbnail("Dal Tadka").src).toBe("/images/dishes/sambar-dal.webp");
    expect(resolveDishThumbnail("Cucumber Raita").src).toBe("/images/dishes/raita-curd.webp");
    expect(resolveDishThumbnail("Paneer Butter Masala").src).toBe("/images/dishes/sabzi-curry.webp");
  });
});
