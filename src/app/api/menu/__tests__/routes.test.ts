import { MealType, Role } from "@prisma/client";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  FINALIZED_14_DAY_CYCLE_ENTRIES,
  FINALIZED_MENU_ANCHOR_DATE,
  FINALIZED_MENU_CYCLE_LENGTH,
} from "@/lib/menu/finalized-menu";

const {
  requireAuthMock,
  getResolvedMenuForRangeMock,
  getMenuCycleConfigMock,
  listMenuHistoryMock,
  upsertDailyMenuMock,
  upsertMenuCycleMock,
} = vi.hoisted(() => ({
  requireAuthMock: vi.fn(),
  getResolvedMenuForRangeMock: vi.fn(),
  getMenuCycleConfigMock: vi.fn(),
  listMenuHistoryMock: vi.fn(),
  upsertDailyMenuMock: vi.fn(),
  upsertMenuCycleMock: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  requireAuth: requireAuthMock,
}));

vi.mock("@/services/menu.service", async () => {
  const actual =
    await vi.importActual<typeof import("@/services/menu.service")>("@/services/menu.service");
  return {
    ...actual,
    getResolvedMenuForRange: getResolvedMenuForRangeMock,
    getMenuCycleConfig: getMenuCycleConfigMock,
    listMenuHistory: listMenuHistoryMock,
    upsertDailyMenu: upsertDailyMenuMock,
    upsertMenuCycle: upsertMenuCycleMock,
  };
});

import { GET as studentGetMenu } from "@/app/api/student/menu/route";
import { GET as adminGetMenu } from "@/app/api/admin/menu/route";
import { POST as adminPostDaily } from "@/app/api/admin/menu/daily/route";
import { POST as adminPostCycle } from "@/app/api/admin/menu/cycle/route";
import { ForbiddenError } from "@/lib/errors";

describe("Menu API route contracts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getResolvedMenuForRangeMock.mockResolvedValue({
      startDate: "2026-12-07",
      endDate: "2027-01-03",
      anchorDate: FINALIZED_MENU_ANCHOR_DATE,
      cycleLength: FINALIZED_MENU_CYCLE_LENGTH,
      days: [
        {
          mealDate: "2026-12-07",
          dayOfWeek: 1,
          dayName: "Monday",
          cycleDayIndex: 0,
          cycleDayNumber: 1,
          cycleWeek: 1,
          rotationWeek: 1,
          meals: [
            {
              mealType: MealType.BREAKFAST,
              source: "CYCLE",
              dishes: ["Idli", "Sambar", "Coconut Chutney"],
              normalizedDishes: ["idli", "sambar", "coconut chutney"],
              isPublished: true,
              isMealClosed: false,
              closedReason: null,
              emergencyWindowUntil: null,
            },
          ],
        },
      ],
    });
    getMenuCycleConfigMock.mockResolvedValue({
      anchorDate: FINALIZED_MENU_ANCHOR_DATE,
      cycleLength: FINALIZED_MENU_CYCLE_LENGTH,
      entries: FINALIZED_14_DAY_CYCLE_ENTRIES.map((e, i) => ({ id: `c_${i}`, ...e })),
    });
    listMenuHistoryMock.mockResolvedValue([]);
    upsertDailyMenuMock.mockResolvedValue({
      menuItem: { id: "daily_1", mealDate: "2026-12-07", mealType: MealType.LUNCH },
      alreadyCancelledCount: 0,
      warning: null,
    });
    upsertMenuCycleMock.mockResolvedValue([{ id: "c_0" }]);
  });

  it("GET /api/student/menu returns 28-day resolved finalized menu for students", async () => {
    requireAuthMock.mockResolvedValueOnce({ user: { id: "stu_1", role: Role.STUDENT } });
    const req = new NextRequest("http://localhost:3000/api/student/menu?days=28");
    const res = await studentGetMenu(req);
    expect(res.status).toBe(200);
    expect(requireAuthMock).toHaveBeenCalledWith(Role.STUDENT);
    expect(getResolvedMenuForRangeMock).toHaveBeenCalledWith(expect.any(String), 28);
    const json = (await res.json()) as { cycleLength: number; days: Array<{ mealDate: string }> };
    expect(json.cycleLength).toBe(14);
    expect(json.days[0]?.mealDate).toBe("2026-12-07");
  });

  it("GET /api/admin/menu returns 14-day cycle entries alongside 28-day calendar preview", async () => {
    requireAuthMock.mockResolvedValueOnce({ user: { id: "adm_1", role: Role.ADMIN } });
    const req = new NextRequest("http://localhost:3000/api/admin/menu?days=28");
    const res = await adminGetMenu(req);
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      cycle: { cycleLength: number; entries: unknown[] };
      days: unknown[];
    };
    expect(json.cycle.cycleLength).toBe(14);
    expect(json.cycle.entries).toHaveLength(42);
  });

  it("POST /api/admin/menu/daily and /cycle validate admin role and persist edits", async () => {
    requireAuthMock.mockRejectedValueOnce(new ForbiddenError("Admins only"));
    const denied = await adminPostDaily(
      new NextRequest("http://localhost:3000/api/admin/menu/daily", {
        method: "POST",
        body: JSON.stringify({ mealDate: "2026-12-07", mealType: "LUNCH", dishes: ["Dal"] }),
      })
    );
    expect(denied.status).toBe(403);

    requireAuthMock.mockResolvedValueOnce({ user: { id: "adm_1", role: Role.ADMIN } });
    const dailyOk = await adminPostDaily(
      new NextRequest("http://localhost:3000/api/admin/menu/daily", {
        method: "POST",
        body: JSON.stringify({
          mealDate: "2026-12-07",
          mealType: MealType.LUNCH,
          dishes: ["Rice", "Chapati", "Sambar"],
        }),
      })
    );
    expect(dailyOk.status).toBe(200);
    expect(upsertDailyMenuMock).toHaveBeenCalledTimes(1);

    requireAuthMock.mockResolvedValueOnce({ user: { id: "adm_1", role: Role.ADMIN } });
    const cycleOk = await adminPostCycle(
      new NextRequest("http://localhost:3000/api/admin/menu/cycle", {
        method: "POST",
        body: JSON.stringify({
          cycleLength: 14,
          anchorDate: "2026-01-05",
          entries: [
            {
              dayIndex: 0,
              mealType: MealType.BREAKFAST,
              dishes: ["Idli", "Sambar", "Coconut Chutney"],
            },
          ],
        }),
      })
    );
    expect(cycleOk.status).toBe(200);
    expect(upsertMenuCycleMock).toHaveBeenCalledTimes(1);
  });
});
