import { MealType } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { normalizeDishList, resolveMealMenuFromRecords } from "../menu.service";

describe("menu.service precedence & normalization", () => {
  it("normalizes and deduplicates veg dish names", () => {
    const res = normalizeDishList([
      "  masala   dosa ",
      "MASALA DOSA",
      "idli sambar",
      "avalakki (poha)",
    ]);
    expect(res.displayDishes).toEqual(["Masala Dosa", "Idli Sambar", "Avalakki (Poha)"]);
    expect(res.normalizedDishes).toEqual(["masala dosa", "idli sambar", "avalakki (poha)"]);
  });

  it("applies precedence: daily override > weekly template > cycle > unpublished", () => {
    const cycle = [
      {
        cycleLength: 3,
        dayIndex: 0,
        anchorDate: "2026-12-01",
        dishes: ["Cycle Poha"],
        normalizedDishes: ["cycle poha"],
      },
      {
        cycleLength: 3,
        dayIndex: 1,
        anchorDate: "2026-12-01",
        dishes: ["Cycle Upma"],
        normalizedDishes: ["cycle upma"],
      },
    ];
    const template = {
      dishes: ["Template Idli"],
      normalizedDishes: ["template idli"],
    };
    const daily = {
      dishes: ["Daily Pongal"],
      normalizedDishes: ["daily pongal"],
      isMealClosed: false,
      closedReason: null,
      emergencyWindowUntil: null,
    };

    expect(
      resolveMealMenuFromRecords({
        mealDate: "2026-12-02",
        mealType: MealType.BREAKFAST,
        dailyItem: daily,
        weeklyTemplate: template,
        cycleEntries: cycle,
      }).source
    ).toBe("DAILY");

    expect(
      resolveMealMenuFromRecords({
        mealDate: "2026-12-02",
        mealType: MealType.BREAKFAST,
        dailyItem: null,
        weeklyTemplate: template,
        cycleEntries: cycle,
      }).source
    ).toBe("WEEKLY_TEMPLATE");

    const fromCycle = resolveMealMenuFromRecords({
      mealDate: "2026-12-02",
      mealType: MealType.BREAKFAST,
      dailyItem: null,
      weeklyTemplate: null,
      cycleEntries: cycle,
    });
    expect(fromCycle.source).toBe("CYCLE");
    expect(fromCycle.dishes).toEqual(["Cycle Upma"]);

    const unpublished = resolveMealMenuFromRecords({
      mealDate: "2026-12-03",
      mealType: MealType.BREAKFAST,
      dailyItem: null,
      weeklyTemplate: null,
      cycleEntries: cycle,
    });
    expect(unpublished.source).toBe("UNPUBLISHED");
    expect(unpublished.isPublished).toBe(false);
  });
});
