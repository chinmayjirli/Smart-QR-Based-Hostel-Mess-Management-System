import { MealType } from "@prisma/client";
import { diffIstDays, getIstDayOfWeek } from "@/lib/time/ist";

/**
 * Permanent Monday anchor used to repeat the 14-day cycle across all months and leap years.
 * 2026-01-05 is a Monday (dayOfWeek = 1), so:
 *   offset % 14 in 0..6  -> Week 1 (Monday..Sunday)
 *   offset % 14 in 7..13 -> Week 2 (Monday..Sunday)
 *   Weeks 3 & 4 repeat Weeks 1 & 2 identically via modulo 14.
 */
export const FINALIZED_MENU_ANCHOR_DATE = "2026-01-05";
export const FINALIZED_MENU_CYCLE_LENGTH = 14;

export interface FinalizedMenuDaySpec {
  week: 1 | 2;
  dayNumber: number; // 1..14
  dayIndex: number; // 0..13 (0 = Week 1 Monday)
  dayOfWeek: number; // 0 (Sunday) .. 6 (Saturday)
  dayName: string;
  meals: {
    BREAKFAST: readonly string[];
    LUNCH: readonly string[];
    DINNER: readonly string[];
  };
}

export interface FinalizedMenuCycleEntry {
  week: 1 | 2;
  dayNumber: number;
  dayIndex: number;
  dayOfWeek: number;
  dayName: string;
  mealType: MealType;
  dishes: string[];
  normalizedDishes: string[];
}

export const FINALIZED_14_DAY_MENU: readonly FinalizedMenuDaySpec[] = [
  // ================= WEEK 1 (Days 1-7) =================
  {
    week: 1,
    dayNumber: 1,
    dayIndex: 0,
    dayOfWeek: 1,
    dayName: "Monday",
    meals: {
      BREAKFAST: ["Idli", "Sambar", "Coconut Chutney"],
      LUNCH: ["Rice", "Chapati", "Sambar", "Beans Palya", "Rasam", "Curd"],
      DINNER: ["Chapati", "Vegetable Kurma", "Rice"],
    },
  },
  {
    week: 1,
    dayNumber: 2,
    dayIndex: 1,
    dayOfWeek: 2,
    dayName: "Tuesday",
    meals: {
      BREAKFAST: ["Vegetable Upma", "Banana"],
      LUNCH: ["Rice", "Chapati", "Dal Tadka", "Cabbage Palya", "Rasam"],
      DINNER: ["Vegetable Khichdi", "Cucumber Raita", "Papad"],
    },
  },
  {
    week: 1,
    dayNumber: 3,
    dayIndex: 2,
    dayOfWeek: 3,
    dayName: "Wednesday",
    meals: {
      BREAKFAST: ["Masala Dosa", "Chutney"],
      LUNCH: ["Rice", "Chapati", "Mixed Vegetable Sambar", "Beetroot Palya", "Curd"],
      DINNER: ["Chapati", "Chana Masala", "Rice"],
    },
  },
  {
    week: 1,
    dayNumber: 4,
    dayIndex: 3,
    dayOfWeek: 4,
    dayName: "Thursday",
    meals: {
      BREAKFAST: ["Pongal", "Coconut Chutney"],
      LUNCH: ["Rice", "Chapati", "Rasam", "Potato Fry", "Dal"],
      DINNER: ["Vegetable Pulao", "Onion Raita"],
    },
  },
  {
    week: 1,
    dayNumber: 5,
    dayIndex: 4,
    dayOfWeek: 5,
    dayName: "Friday",
    meals: {
      BREAKFAST: ["Avalakki (Poha)", "Peanuts"],
      LUNCH: ["Rice", "Chapati", "Sambar", "Aloo Beans Palya", "Buttermilk"],
      DINNER: ["Tomato Bath", "Cucumber Raita"],
    },
  },
  {
    week: 1,
    dayNumber: 6,
    dayIndex: 5,
    dayOfWeek: 6,
    dayName: "Saturday",
    meals: {
      BREAKFAST: ["Set Dosa", "Vegetable Sagu"],
      LUNCH: ["Rice", "Chapati", "Dal", "Brinjal Palya", "Rasam"],
      DINNER: ["Vegetable Pulao", "Curd"],
    },
  },
  {
    week: 1,
    dayNumber: 7,
    dayIndex: 6,
    dayOfWeek: 0,
    dayName: "Sunday",
    meals: {
      BREAKFAST: ["Poori", "Potato Sagu"],
      LUNCH: ["Veg Biryani", "Chapati", "Onion Raita", "Sweet"],
      DINNER: ["Chapati", "Paneer Butter Masala", "Rice"],
    },
  },

  // ================= WEEK 2 (Days 8-14) =================
  {
    week: 2,
    dayNumber: 8,
    dayIndex: 7,
    dayOfWeek: 1,
    dayName: "Monday",
    meals: {
      BREAKFAST: ["Rava Dosa", "Chutney"],
      LUNCH: ["Rice", "Chapati", "Drumstick Sambar", "Cabbage Palya", "Rasam"],
      DINNER: ["Chapati", "Dal Fry", "Vegetable Curry"],
    },
  },
  {
    week: 2,
    dayNumber: 9,
    dayIndex: 8,
    dayOfWeek: 2,
    dayName: "Tuesday",
    meals: {
      BREAKFAST: ["Semiya Upma", "Banana"],
      LUNCH: ["Rice", "Chapati", "Tomato Pappu", "Beans Carrot Palya", "Curd"],
      DINNER: ["Chapati", "Aloo Matar Masala", "Jeera Rice"],
    },
  },
  {
    week: 2,
    dayNumber: 10,
    dayIndex: 9,
    dayOfWeek: 3,
    dayName: "Wednesday",
    meals: {
      BREAKFAST: ["Idli", "Medu Vada", "Sambar"],
      LUNCH: ["Rice", "Chapati", "Vegetable Kootu", "Rasam", "Cabbage Palya"],
      DINNER: ["Chapati", "Green Peas Masala", "Rice"],
    },
  },
  {
    week: 2,
    dayNumber: 11,
    dayIndex: 10,
    dayOfWeek: 4,
    dayName: "Thursday",
    meals: {
      BREAKFAST: ["Vegetable Uttapam", "Chutney"],
      LUNCH: ["Rice", "Chapati", "Sambar", "Ladies Finger Fry", "Buttermilk"],
      DINNER: ["Lemon Rice", "Dal Tadka", "Papad"],
    },
  },
  {
    week: 2,
    dayNumber: 12,
    dayIndex: 11,
    dayOfWeek: 5,
    dayName: "Friday",
    meals: {
      BREAKFAST: ["Aloo Paratha", "Curd"],
      LUNCH: ["Rice", "Chapati", "Dal Palak", "Potato Fry", "Rasam"],
      DINNER: ["Chapati", "Soyabean Masala", "Rice"],
    },
  },
  {
    week: 2,
    dayNumber: 13,
    dayIndex: 12,
    dayOfWeek: 6,
    dayName: "Saturday",
    meals: {
      BREAKFAST: ["Vegetable Khichdi", "Chutney"],
      LUNCH: ["Rice", "Chapati", "Sambar", "Pumpkin Palya", "Curd"],
      DINNER: ["Masala Dosa", "Sambar", "Tomato Chutney"],
    },
  },
  {
    week: 2,
    dayNumber: 14,
    dayIndex: 13,
    dayOfWeek: 0,
    dayName: "Sunday",
    meals: {
      BREAKFAST: ["Vegetable Poha", "Banana"],
      LUNCH: ["Bisibele Bath", "Chapati", "Boondi Raita", "Sweet"],
      DINNER: ["Chapati", "Mixed Vegetable Curry", "Rice"],
    },
  },
];

const MEAL_ORDER: readonly MealType[] = [MealType.BREAKFAST, MealType.LUNCH, MealType.DINNER];

export const FINALIZED_14_DAY_CYCLE_ENTRIES: readonly FinalizedMenuCycleEntry[] =
  FINALIZED_14_DAY_MENU.flatMap((day) =>
    MEAL_ORDER.map((mealType) => {
      const dishes = [...day.meals[mealType]];
      return {
        week: day.week,
        dayNumber: day.dayNumber,
        dayIndex: day.dayIndex,
        dayOfWeek: day.dayOfWeek,
        dayName: day.dayName,
        mealType,
        dishes,
        normalizedDishes: dishes.map((d) => d.trim().replace(/\s+/g, " ").toLowerCase()),
      };
    })
  );

const WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

export function resolveCyclePosition(
  mealDate: string,
  anchorDate: string = FINALIZED_MENU_ANCHOR_DATE,
  cycleLength: number = FINALIZED_MENU_CYCLE_LENGTH
): {
  cycleDayIndex: number;
  cycleDayNumber: number;
  cycleWeek: 1 | 2;
  rotationWeek: 1 | 2 | 3 | 4;
  dayOfWeek: number;
  dayName: string;
} {
  const offset = diffIstDays(anchorDate, mealDate);
  const safeLen = Math.max(cycleLength, 1);
  const cycleDayIndex = ((offset % safeLen) + safeLen) % safeLen;
  const cycleDayNumber = cycleDayIndex + 1;
  const cycleWeek: 1 | 2 = cycleDayIndex < 7 ? 1 : 2;
  const fourWeekLen = safeLen === 14 ? 28 : safeLen * 2;
  const posInFourWeeks = ((offset % fourWeekLen) + fourWeekLen) % fourWeekLen;
  const rotationWeek = (Math.min(Math.floor(posInFourWeeks / 7), 3) + 1) as 1 | 2 | 3 | 4;
  const dayOfWeek = getIstDayOfWeek(mealDate);
  return {
    cycleDayIndex,
    cycleDayNumber,
    cycleWeek,
    rotationWeek,
    dayOfWeek,
    dayName: WEEKDAY_NAMES[dayOfWeek] ?? "Monday",
  };
}

export function getFinalizedMenuDishesForRecipeCoverage(): Array<{
  normalizedDishName: string;
  displayName: string;
  usedIn: string[];
}> {
  const byNormalized = new Map<
    string,
    { normalizedDishName: string; displayName: string; usedIn: string[] }
  >();

  for (const entry of FINALIZED_14_DAY_CYCLE_ENTRIES) {
    const slotLabel = `Week ${entry.week} ${entry.dayName} ${entry.mealType}`;
    for (let i = 0; i < entry.dishes.length; i++) {
      const displayName = entry.dishes[i]!;
      const normalizedDishName = entry.normalizedDishes[i]!;
      const existing = byNormalized.get(normalizedDishName);
      if (existing) {
        existing.usedIn.push(slotLabel);
      } else {
        byNormalized.set(normalizedDishName, {
          normalizedDishName,
          displayName,
          usedIn: [slotLabel],
        });
      }
    }
  }

  return Array.from(byNormalized.values()).sort((a, b) =>
    a.displayName.localeCompare(b.displayName)
  );
}
