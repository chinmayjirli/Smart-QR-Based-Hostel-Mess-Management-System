import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MealType } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { Button } from "@/components/ui/button";
import {
  buildMealScheduleFromSetting,
  resolveMealSettingFromList,
} from "@/services/lifecycle.service";

describe("Mobile responsiveness & batch schedule performance helpers", () => {
  it("resolves effective meal settings deterministically in memory without N+1 queries", () => {
    const settingsDesc = [
      {
        effectiveFrom: "2026-12-20",
        breakfastStartMin: 460,
        breakfastEndMin: 640,
        lunchStartMin: 760,
        lunchEndMin: 910,
        dinnerStartMin: 1210,
        dinnerEndMin: 1300,
        cutoffMinutesBefore: 180,
        guestCutoffMinutesBefore: 90,
        maxGuestsPerHostPerMeal: 4,
        refundValuePaise: 4500,
        guestMealFeePaise: 6500,
      },
      {
        effectiveFrom: "2026-12-01",
        breakfastStartMin: 450,
        breakfastEndMin: 630,
        lunchStartMin: 750,
        lunchEndMin: 900,
        dinnerStartMin: 1200,
        dinnerEndMin: 1290,
        cutoffMinutesBefore: 240,
        guestCutoffMinutesBefore: 120,
        maxGuestsPerHostPerMeal: 3,
        refundValuePaise: 4000,
        guestMealFeePaise: 6000,
      },
    ];

    const earlySetting = resolveMealSettingFromList(settingsDesc, "2026-12-15");
    expect(earlySetting?.effectiveFrom).toBe("2026-12-01");

    const laterSetting = resolveMealSettingFromList(settingsDesc, "2026-12-20");
    expect(laterSetting?.effectiveFrom).toBe("2026-12-20");

    const lunchEarly = buildMealScheduleFromSetting("2026-12-15", MealType.LUNCH, earlySetting);
    const lunchLater = buildMealScheduleFromSetting("2026-12-20", MealType.LUNCH, laterSetting);
    const fallback = buildMealScheduleFromSetting("2026-11-01", MealType.DINNER, null);

    expect(lunchEarly.refundValuePaise).toBe(4000);
    expect(lunchEarly.startMinutes).toBe(750);
    expect(lunchLater.refundValuePaise).toBe(4500);
    expect(lunchLater.startMinutes).toBe(760);
    expect(fallback.refundValuePaise).toBe(4000);
    expect(fallback.startMinutes).toBe(1200);
  });

  it("ensures small buttons retain comfortable touch height on mobile while remaining compact on sm+", () => {
    const html = renderToStaticMarkup(React.createElement(Button, { size: "sm" }, "Action"));
    expect(html).toContain("h-10");
    expect(html).toContain("sm:h-8");
  });
});
