import { MealType } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { normalizeDishList, resolveMealMenuFromRecords } from "../menu.service";
import { FOURTEEN_DAY_VEG_MENU } from "../../../prisma/mess-menu";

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

  it("applies precedence: daily override > 14-day cycle > weekly template > unpublished", () => {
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

    const fromCycle = resolveMealMenuFromRecords({
      mealDate: "2026-12-02",
      mealType: MealType.BREAKFAST,
      dailyItem: null,
      weeklyTemplate: template,
      cycleEntries: cycle,
    });
    expect(fromCycle.source).toBe("CYCLE");
    expect(fromCycle.dishes).toEqual(["Cycle Upma"]);

    const fromTemplate = resolveMealMenuFromRecords({
      mealDate: "2026-12-03",
      mealType: MealType.BREAKFAST,
      dailyItem: null,
      weeklyTemplate: template,
      cycleEntries: [],
    });
    expect(fromTemplate.source).toBe("WEEKLY_TEMPLATE");
    expect(fromTemplate.dishes).toEqual(["Template Idli"]);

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


describe("official 14-day MessMate demo menu", () => {
  it("contains exactly 14 days with breakfast, lunch, and dinner for every day", () => {
    expect(FOURTEEN_DAY_VEG_MENU).toHaveLength(42);
    expect(FOURTEEN_DAY_VEG_MENU.filter((entry) => entry.dishes.length > 0)).toHaveLength(41);
    for (let dayIndex = 0; dayIndex < 14; dayIndex++) {
      for (const mealType of [MealType.BREAKFAST, MealType.LUNCH, MealType.DINNER]) {
        expect(
          FOURTEEN_DAY_VEG_MENU.filter(
            (entry) => entry.dayIndex === dayIndex && entry.mealType === mealType
          )
        ).toHaveLength(1);
      }
    }
  });

  it("keeps the user's explicitly finalized dish replacements", () => {
    const dishes = (dayIndex: number, mealType: MealType) =>
      FOURTEEN_DAY_VEG_MENU.find(
        (entry) => entry.dayIndex === dayIndex && entry.mealType === mealType
      )?.dishes;

    expect(dishes(6, MealType.BREAKFAST)).toEqual([]);
    expect(dishes(1, MealType.DINNER)).toEqual([
      "Vegetable Khichdi",
      "Cucumber Raita",
      "Papad",
    ]);
    expect(dishes(4, MealType.DINNER)).toEqual(["Tomato Bath", "Cucumber Raita"]);
    expect(dishes(5, MealType.DINNER)).toEqual(["Vegetable Pulao", "Curd", "Papad"]);
    expect(dishes(4, MealType.DINNER)).toEqual(["Tomato Bath", "Cucumber Raita"]);
    expect(dishes(8, MealType.DINNER)).toEqual([
      "Chapati",
      "Aloo Matar Masala",
      "Jeera Rice",
    ]);
    expect(dishes(13, MealType.BREAKFAST)).toEqual(["Vegetable Poha", "Banana"]);
  });
});
