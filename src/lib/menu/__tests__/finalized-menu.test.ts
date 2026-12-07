import fs from "node:fs";
import path from "node:path";
import { MealType } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { addIstDays } from "@/lib/time/ist";
import {
  FINALIZED_14_DAY_CYCLE_ENTRIES,
  FINALIZED_14_DAY_MENU,
  FINALIZED_MENU_ANCHOR_DATE,
  FINALIZED_MENU_CYCLE_LENGTH,
  getFinalizedMenuDishesForRecipeCoverage,
  resolveCyclePosition,
} from "@/lib/menu/finalized-menu";
import { resolveMealMenuFromRecords } from "@/services/menu.service";

const EXPECTED_MENU_TABLE: Array<{
  week: 1 | 2;
  dayName: string;
  breakfast: string[];
  lunch: string[];
  dinner: string[];
}> = [
  // Week 1
  {
    week: 1,
    dayName: "Monday",
    breakfast: ["Idli", "Sambar", "Coconut Chutney"],
    lunch: ["Rice", "Chapati", "Sambar", "Beans Palya", "Rasam", "Curd"],
    dinner: ["Chapati", "Vegetable Kurma", "Rice"],
  },
  {
    week: 1,
    dayName: "Tuesday",
    breakfast: ["Vegetable Upma", "Banana"],
    lunch: ["Rice", "Chapati", "Dal Tadka", "Cabbage Palya", "Rasam"],
    dinner: ["Vegetable Khichdi", "Cucumber Raita", "Papad"],
  },
  {
    week: 1,
    dayName: "Wednesday",
    breakfast: ["Masala Dosa", "Chutney"],
    lunch: ["Rice", "Chapati", "Mixed Vegetable Sambar", "Beetroot Palya", "Curd"],
    dinner: ["Chapati", "Chana Masala", "Rice"],
  },
  {
    week: 1,
    dayName: "Thursday",
    breakfast: ["Pongal", "Coconut Chutney"],
    lunch: ["Rice", "Chapati", "Rasam", "Potato Fry", "Dal"],
    dinner: ["Vegetable Pulao", "Onion Raita"],
  },
  {
    week: 1,
    dayName: "Friday",
    breakfast: ["Avalakki (Poha)", "Peanuts"],
    lunch: ["Rice", "Chapati", "Sambar", "Aloo Beans Palya", "Buttermilk"],
    dinner: ["Tomato Bath", "Cucumber Raita"],
  },
  {
    week: 1,
    dayName: "Saturday",
    breakfast: ["Set Dosa", "Vegetable Sagu"],
    lunch: ["Rice", "Chapati", "Dal", "Brinjal Palya", "Rasam"],
    dinner: ["Vegetable Pulao", "Curd"],
  },
  {
    week: 1,
    dayName: "Sunday",
    breakfast: ["Poori", "Potato Sagu"],
    lunch: ["Veg Biryani", "Chapati", "Onion Raita", "Sweet"],
    dinner: ["Chapati", "Paneer Butter Masala", "Rice"],
  },
  // Week 2
  {
    week: 2,
    dayName: "Monday",
    breakfast: ["Rava Dosa", "Chutney"],
    lunch: ["Rice", "Chapati", "Drumstick Sambar", "Cabbage Palya", "Rasam"],
    dinner: ["Chapati", "Dal Fry", "Vegetable Curry"],
  },
  {
    week: 2,
    dayName: "Tuesday",
    breakfast: ["Semiya Upma", "Banana"],
    lunch: ["Rice", "Chapati", "Tomato Pappu", "Beans Carrot Palya", "Curd"],
    dinner: ["Chapati", "Aloo Matar Masala", "Jeera Rice"],
  },
  {
    week: 2,
    dayName: "Wednesday",
    breakfast: ["Idli", "Medu Vada", "Sambar"],
    lunch: ["Rice", "Chapati", "Vegetable Kootu", "Rasam", "Cabbage Palya"],
    dinner: ["Chapati", "Green Peas Masala", "Rice"],
  },
  {
    week: 2,
    dayName: "Thursday",
    breakfast: ["Vegetable Uttapam", "Chutney"],
    lunch: ["Rice", "Chapati", "Sambar", "Ladies Finger Fry", "Buttermilk"],
    dinner: ["Lemon Rice", "Dal Tadka", "Papad"],
  },
  {
    week: 2,
    dayName: "Friday",
    breakfast: ["Aloo Paratha", "Curd"],
    lunch: ["Rice", "Chapati", "Dal Palak", "Potato Fry", "Rasam"],
    dinner: ["Chapati", "Soyabean Masala", "Rice"],
  },
  {
    week: 2,
    dayName: "Saturday",
    breakfast: ["Vegetable Khichdi", "Chutney"],
    lunch: ["Rice", "Chapati", "Sambar", "Pumpkin Palya", "Curd"],
    dinner: ["Masala Dosa", "Sambar", "Tomato Chutney"],
  },
  {
    week: 2,
    dayName: "Sunday",
    breakfast: ["Vegetable Poha", "Banana"],
    lunch: ["Bisibele Bath", "Chapati", "Boondi Raita", "Sweet"],
    dinner: ["Chapati", "Mixed Vegetable Curry", "Rice"],
  },
];

describe("Finalized 14-day hostel mess menu data & invariants", () => {
  it("contains exactly 14 days, 3 meals per day, and 42 total entries matching the approved menu", () => {
    expect(FINALIZED_14_DAY_MENU).toHaveLength(14);
    expect(FINALIZED_14_DAY_CYCLE_ENTRIES).toHaveLength(42);
    expect(FINALIZED_MENU_CYCLE_LENGTH).toBe(14);

    for (let i = 0; i < 14; i++) {
      const actual = FINALIZED_14_DAY_MENU[i]!;
      const expected = EXPECTED_MENU_TABLE[i]!;
      expect(actual.dayIndex).toBe(i);
      expect(actual.dayNumber).toBe(i + 1);
      expect(actual.week).toBe(expected.week);
      expect(actual.dayName).toBe(expected.dayName);
      expect([...actual.meals.BREAKFAST]).toEqual(expected.breakfast);
      expect([...actual.meals.LUNCH]).toEqual(expected.lunch);
      expect([...actual.meals.DINNER]).toEqual(expected.dinner);
    }
  });

  it("enforces all mandatory dish rules across all 14 days (strictly veg, Chapati in all lunches, exact specials)", () => {
    const nonVegRegex = /\b(egg|eggs|chicken|mutton|fish|meat|prawn|beef|pork|omelette)\b/i;
    const oldRandomRegex = /\b(jolada rotti|ennegayi|girmit|jhunka|shenga|holige|mysore pak)\b/i;

    for (const day of FINALIZED_14_DAY_MENU) {
      expect(day.meals.LUNCH).toContain("Chapati");
      for (const dishes of [day.meals.BREAKFAST, day.meals.LUNCH, day.meals.DINNER]) {
        const joined = dishes.join(" ");
        expect(joined).not.toMatch(nonVegRegex);
        expect(joined).not.toMatch(oldRandomRegex);
      }
    }

    // Specific rules #5 - #10
    expect([...FINALIZED_14_DAY_MENU[5]!.meals.DINNER]).toEqual(["Vegetable Pulao", "Curd"]);
    expect([...FINALIZED_14_DAY_MENU[1]!.meals.DINNER]).toEqual([
      "Vegetable Khichdi",
      "Cucumber Raita",
      "Papad",
    ]);
    expect([...FINALIZED_14_DAY_MENU[4]!.meals.DINNER]).toEqual(["Tomato Bath", "Cucumber Raita"]);
    expect([...FINALIZED_14_DAY_MENU[8]!.meals.DINNER]).toEqual([
      "Chapati",
      "Aloo Matar Masala",
      "Jeera Rice",
    ]);
    expect([...FINALIZED_14_DAY_MENU[13]!.meals.BREAKFAST]).toEqual(["Vegetable Poha", "Banana"]);
    expect([...FINALIZED_14_DAY_MENU[6]!.meals.BREAKFAST]).toEqual(["Poori", "Potato Sagu"]);
  });

  it("matches migration 0007_finalized_14_day_menu SQL inserts with all 42 entries", () => {
    const sqlPath = path.resolve(
      process.cwd(),
      "prisma/migrations/0007_finalized_14_day_menu/migration.sql"
    );
    const sql = fs.readFileSync(sqlPath, "utf8");
    expect(sql).toContain('DELETE FROM "menu_templates";');
    expect(sql).toContain('DELETE FROM "menu_cycles";');

    for (const entry of FINALIZED_14_DAY_CYCLE_ENTRIES) {
      const id = `finalized_d${String(entry.dayIndex).padStart(2, "0")}_${entry.mealType.toLowerCase()}`;
      expect(sql).toContain(`'${id}', 14, ${entry.dayIndex}, '${entry.mealType}'::"MealType"`);
    }
  });

  it("deduplicates shared dishes for recipe coverage", () => {
    const uniqueDishes = getFinalizedMenuDishesForRecipeCoverage();
    const names = uniqueDishes.map((d) => d.normalizedDishName);
    expect(new Set(names).size).toBe(names.length);
    const chapati = uniqueDishes.find((d) => d.normalizedDishName === "chapati");
    expect(chapati).toBeDefined();
    expect(chapati!.usedIn.length).toBeGreaterThanOrEqual(14);
  });
});

describe("4-week repeating rotation across months and leap years", () => {
  const cycleRecords = FINALIZED_14_DAY_CYCLE_ENTRIES.map((e) => ({
    cycleLength: FINALIZED_MENU_CYCLE_LENGTH,
    dayIndex: e.dayIndex,
    mealType: e.mealType,
    anchorDate: FINALIZED_MENU_ANCHOR_DATE,
    dishes: e.dishes,
    normalizedDishes: e.normalizedDishes,
  }));

  function resolveFor(mealDate: string, mealType: MealType) {
    return resolveMealMenuFromRecords({
      mealDate,
      mealType,
      dailyItem: null,
      weeklyTemplate: null,
      cycleEntries: cycleRecords.filter((c) => c.mealType === mealType),
    });
  }

  it("repeats Week 1 identically in Week 3 and Week 2 identically in Week 4", () => {
    const week1Start = "2026-12-07"; // Monday (diff from 2026-01-05 is 336 days = 24 * 14)
    expect(resolveCyclePosition(week1Start).rotationWeek).toBe(1);
    expect(resolveCyclePosition(week1Start).cycleDayIndex).toBe(0);

    for (let d = 0; d < 7; d++) {
      const w1Date = addIstDays(week1Start, d);
      const w2Date = addIstDays(week1Start, 7 + d);
      const w3Date = addIstDays(week1Start, 14 + d);
      const w4Date = addIstDays(week1Start, 21 + d);

      expect(resolveCyclePosition(w1Date).rotationWeek).toBe(1);
      expect(resolveCyclePosition(w2Date).rotationWeek).toBe(2);
      expect(resolveCyclePosition(w3Date).rotationWeek).toBe(3);
      expect(resolveCyclePosition(w4Date).rotationWeek).toBe(4);

      for (const meal of [MealType.BREAKFAST, MealType.LUNCH, MealType.DINNER]) {
        expect(resolveFor(w3Date, meal).dishes).toEqual(resolveFor(w1Date, meal).dishes);
        expect(resolveFor(w4Date, meal).dishes).toEqual(resolveFor(w2Date, meal).dishes);
      }
    }
  });

  it("continues seamlessly across 28/29/30/31-day month boundaries and leap year Feb 29", () => {
    // 2026-01-31 -> 2026-02-01 (31-day Jan to 28-day Feb)
    const jan31Pos = resolveCyclePosition("2026-01-31");
    const feb01Pos = resolveCyclePosition("2026-02-01");
    expect((feb01Pos.cycleDayIndex - jan31Pos.cycleDayIndex + 14) % 14).toBe(1);

    // Non-leap 2026-02-28 (Saturday) -> 2026-03-01 (Sunday)
    const feb28_2026 = resolveCyclePosition("2026-02-28");
    const mar01_2026 = resolveCyclePosition("2026-03-01");
    expect(feb28_2026.dayName).toBe("Saturday");
    expect(mar01_2026.dayName).toBe("Sunday");
    expect((mar01_2026.cycleDayIndex - feb28_2026.cycleDayIndex + 14) % 14).toBe(1);

    // Leap year 2028-02-28 (Monday) -> 2028-02-29 (Tuesday) -> 2028-03-01 (Wednesday)
    const feb28_2028 = resolveCyclePosition("2028-02-28");
    const feb29_2028 = resolveCyclePosition("2028-02-29");
    const mar01_2028 = resolveCyclePosition("2028-03-01");
    expect(feb28_2028.dayName).toBe("Monday");
    expect(feb29_2028.dayName).toBe("Tuesday");
    expect(mar01_2028.dayName).toBe("Wednesday");
    expect((feb29_2028.cycleDayIndex - feb28_2028.cycleDayIndex + 14) % 14).toBe(1);
    expect((mar01_2028.cycleDayIndex - feb29_2028.cycleDayIndex + 14) % 14).toBe(1);

    // Year rollover 2026-12-31 (Thursday) -> 2027-01-01 (Friday)
    const dec31 = resolveCyclePosition("2026-12-31");
    const jan01 = resolveCyclePosition("2027-01-01");
    expect(dec31.dayName).toBe("Thursday");
    expect(jan01.dayName).toBe("Friday");
    expect((jan01.cycleDayIndex - dec31.cycleDayIndex + 14) % 14).toBe(1);
  });
});
