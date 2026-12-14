import { ApprovalStatus, CancellationStatus, MealType, Role } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { BadRequestError } from "@/lib/errors";
import { type Clock, resolveNow } from "@/lib/time/clock";
import { addIstDays, diffIstDays, toIstDateString } from "@/lib/time/ist";
import {
  FINALIZED_14_DAY_CYCLE_ENTRIES,
  FINALIZED_MENU_ANCHOR_DATE,
  FINALIZED_MENU_CYCLE_LENGTH,
  resolveCyclePosition,
} from "@/lib/menu/finalized-menu";
import { adminChannel, broadcastStudentsChannel } from "@/lib/realtime/types";
import { auditLogRepository } from "@/repositories/audit-log.repository";
import { getMealScheduleForDate } from "@/services/lifecycle.service";
import { sendNotification } from "@/services/notification.service";
import {
  dispatchCommittedRealtimeEvents,
  recordRealtimeEventsInTx,
} from "@/services/realtime.service";

export const EMERGENCY_MENU_WINDOW_MS = 60 * 60 * 1000; // 60 minutes after menu change

export function normalizeDishName(raw: string): { display: string; normalized: string } {
  const collapsed = raw.trim().replace(/\s+/g, " ");
  const normalized = collapsed.toLowerCase();
  const display = normalized.replace(
    /(^|[\s(/-])([a-z])/g,
    (_, prefix: string, ch: string) => `${prefix}${ch.toUpperCase()}`
  );
  return { display, normalized };
}

export function normalizeDishList(dishes: string[]): {
  displayDishes: string[];
  normalizedDishes: string[];
} {
  const seen = new Set<string>();
  const displayDishes: string[] = [];
  const normalizedDishes: string[] = [];

  for (const raw of dishes) {
    const { display, normalized } = normalizeDishName(raw);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    displayDishes.push(display);
    normalizedDishes.push(normalized);
  }

  return { displayDishes, normalizedDishes };
}

export type MenuSource = "DAILY" | "WEEKLY_TEMPLATE" | "CYCLE" | "UNPUBLISHED";

export interface ResolvedMealMenu {
  mealDate: string;
  mealType: MealType;
  source: MenuSource;
  dishes: string[];
  normalizedDishes: string[];
  isPublished: boolean;
  isMealClosed: boolean;
  closedReason: string | null;
  emergencyWindowUntil: Date | null;
}

export function resolveMealMenuFromRecords(input: {
  mealDate: string;
  mealType: MealType;
  dailyItem?: {
    dishes: string[];
    normalizedDishes: string[];
    isMealClosed: boolean;
    closedReason: string | null;
    emergencyWindowUntil: Date | null;
  } | null;
  weeklyTemplate?: { dishes: string[]; normalizedDishes: string[] } | null;
  cycleEntries: Array<{
    cycleLength: number;
    dayIndex: number;
    anchorDate: string;
    dishes: string[];
    normalizedDishes: string[];
  }>;
}): ResolvedMealMenu {
  if (input.dailyItem) {
    return {
      mealDate: input.mealDate,
      mealType: input.mealType,
      source: "DAILY",
      dishes: input.dailyItem.dishes,
      normalizedDishes: input.dailyItem.normalizedDishes,
      isPublished: input.dailyItem.dishes.length > 0,
      isMealClosed: input.dailyItem.isMealClosed,
      closedReason: input.dailyItem.closedReason,
      emergencyWindowUntil: input.dailyItem.emergencyWindowUntil,
    };
  }

  if (input.cycleEntries.length > 0) {
    const first = input.cycleEntries[0]!;
    const offset = diffIstDays(first.anchorDate, input.mealDate);
    const len = first.cycleLength;
    const dayIndex = ((offset % len) + len) % len;
    const matched = input.cycleEntries.find((c) => c.dayIndex === dayIndex);
    if (matched && matched.dishes.length > 0) {
      return {
        mealDate: input.mealDate,
        mealType: input.mealType,
        source: "CYCLE",
        dishes: matched.dishes,
        normalizedDishes: matched.normalizedDishes,
        isPublished: true,
        isMealClosed: false,
        closedReason: null,
        emergencyWindowUntil: null,
      };
    }
  }

  if (input.weeklyTemplate && input.weeklyTemplate.dishes.length > 0) {
    return {
      mealDate: input.mealDate,
      mealType: input.mealType,
      source: "WEEKLY_TEMPLATE",
      dishes: input.weeklyTemplate.dishes,
      normalizedDishes: input.weeklyTemplate.normalizedDishes,
      isPublished: true,
      isMealClosed: false,
      closedReason: null,
      emergencyWindowUntil: null,
    };
  }

  return {
    mealDate: input.mealDate,
    mealType: input.mealType,
    source: "UNPUBLISHED",
    dishes: [],
    normalizedDishes: [],
    isPublished: false,
    isMealClosed: false,
    closedReason: null,
    emergencyWindowUntil: null,
  };
}

export async function getResolvedMenuForRange(startDate: string, daysCount: number) {
  const clampedDays = Math.min(Math.max(daysCount, 1), 31);
  const dates: string[] = [];
  for (let i = 0; i < clampedDays; i++) {
    dates.push(addIstDays(startDate, i));
  }

  const endDate = dates[dates.length - 1]!;
  const [dailyItems, templates, cycleEntries] = await Promise.all([
    prisma.menuItem.findMany({
      where: { mealDate: { gte: startDate, lte: endDate } },
    }),
    prisma.menuTemplate.findMany(),
    prisma.menuCycle.findMany(),
  ]);

  const dailyMap = new Map(dailyItems.map((item) => [`${item.mealDate}:${item.mealType}`, item]));
  const templateMap = new Map(templates.map((t) => [`${t.dayOfWeek}:${t.mealType}`, t]));

  const effectiveAnchor = cycleEntries[0]?.anchorDate ?? FINALIZED_MENU_ANCHOR_DATE;
  const effectiveCycleLen = cycleEntries[0]?.cycleLength ?? FINALIZED_MENU_CYCLE_LENGTH;

  const days = dates.map((mealDate) => {
    const position = resolveCyclePosition(mealDate, effectiveAnchor, effectiveCycleLen);
    const dayOfWeek = position.dayOfWeek;
    const meals = [MealType.BREAKFAST, MealType.LUNCH, MealType.DINNER].map((mealType) => {
      const dailyItem = dailyMap.get(`${mealDate}:${mealType}`) ?? null;
      const weeklyTemplate = templateMap.get(`${dayOfWeek}:${mealType}`) ?? null;
      const cycleForMeal = cycleEntries.filter((c) => c.mealType === mealType);

      return resolveMealMenuFromRecords({
        mealDate,
        mealType,
        dailyItem,
        weeklyTemplate,
        cycleEntries: cycleForMeal,
      });
    });

    return {
      mealDate,
      dayOfWeek,
      dayName: position.dayName,
      cycleDayIndex: position.cycleDayIndex,
      cycleDayNumber: position.cycleDayNumber,
      cycleWeek: position.cycleWeek,
      rotationWeek: position.rotationWeek,
      meals,
    };
  });

  return {
    startDate,
    endDate,
    anchorDate: effectiveAnchor,
    cycleLength: effectiveCycleLen,
    days,
  };
}

export async function getMenuCycleConfig() {
  const rows = await prisma.menuCycle.findMany({
    orderBy: [{ dayIndex: "asc" }, { mealType: "asc" }],
  });
  return {
    anchorDate: rows[0]?.anchorDate ?? FINALIZED_MENU_ANCHOR_DATE,
    cycleLength: rows[0]?.cycleLength ?? FINALIZED_MENU_CYCLE_LENGTH,
    entries: rows,
  };
}

export async function syncFinalized14DayMenu(input: {
  adminUserId?: string;
  anchorDate?: string;
  clearWeeklyTemplates?: boolean;
}) {
  const anchorDate = input.anchorDate ?? FINALIZED_MENU_ANCHOR_DATE;
  const { result, events } = await prisma.$transaction(async (tx) => {
    if (input.clearWeeklyTemplates !== false) {
      await tx.menuTemplate.deleteMany({});
    }
    await tx.menuCycle.deleteMany({});

    for (const entry of FINALIZED_14_DAY_CYCLE_ENTRIES) {
      const { displayDishes, normalizedDishes } = normalizeDishList(entry.dishes);
      await tx.menuCycle.create({
        data: {
          cycleLength: FINALIZED_MENU_CYCLE_LENGTH,
          dayIndex: entry.dayIndex,
          mealType: entry.mealType,
          dishes: displayDishes,
          normalizedDishes,
          anchorDate,
          ...(input.adminUserId ? { updatedById: input.adminUserId } : {}),
        },
      });
    }

    const outbox = await recordRealtimeEventsInTx(tx, [
      {
        channel: broadcastStudentsChannel(),
        eventType: "menu.cycle_updated",
        entityType: "MenuCycle",
        entityId: anchorDate,
        payload: { anchorDate, cycleLength: FINALIZED_MENU_CYCLE_LENGTH },
      },
      {
        channel: adminChannel(),
        eventType: "menu.cycle_updated",
        entityType: "MenuCycle",
        entityId: anchorDate,
        payload: { anchorDate, cycleLength: FINALIZED_MENU_CYCLE_LENGTH },
      },
    ]);

    return {
      result: {
        anchorDate,
        cycleLength: FINALIZED_MENU_CYCLE_LENGTH,
        entryCount: FINALIZED_14_DAY_CYCLE_ENTRIES.length,
      },
      events: outbox,
    };
  });

  dispatchCommittedRealtimeEvents(events);
  return result;
}

export async function upsertDailyMenu(input: {
  adminUserId: string;
  mealDate: string;
  mealType: MealType;
  dishes: string[];
  ipAddress: string;
  now?: Date;
  clock?: Clock;
}) {
  const now = resolveNow(input.clock, input.now);
  const { displayDishes, normalizedDishes } = normalizeDishList(input.dishes);
  if (displayDishes.length === 0) {
    throw new BadRequestError("At least one veg dish name is required.");
  }

  const [existing, alreadyCancelledCount, schedule] = await Promise.all([
    prisma.menuItem.findUnique({
      where: { mealDate_mealType: { mealDate: input.mealDate, mealType: input.mealType } },
    }),
    prisma.cancellation.count({
      where: {
        mealDate: input.mealDate,
        mealType: input.mealType,
        status: CancellationStatus.CANCELLED,
      },
    }),
    getMealScheduleForDate(input.mealDate, input.mealType),
  ]);

  // If cancellations already exist (or past cut-off), open an emergency cancel/un-cancel window
  // capped at the meal window start time. Menu changes never affect already-issued QRs.
  const emergencyUntil =
    alreadyCancelledCount > 0 || now.getTime() >= schedule.cutoffUtc.getTime()
      ? new Date(
          Math.min(now.getTime() + EMERGENCY_MENU_WINDOW_MS, schedule.windowStartUtc.getTime())
        )
      : null;

  const { updated, events } = await prisma.$transaction(async (tx) => {
    const saved = await tx.menuItem.upsert({
      where: { mealDate_mealType: { mealDate: input.mealDate, mealType: input.mealType } },
      update: {
        dishes: displayDishes,
        normalizedDishes,
        updatedById: input.adminUserId,
        ...(emergencyUntil && emergencyUntil.getTime() > now.getTime()
          ? { emergencyWindowUntil: emergencyUntil }
          : {}),
      },
      create: {
        mealDate: input.mealDate,
        mealType: input.mealType,
        dishes: displayDishes,
        normalizedDishes,
        updatedById: input.adminUserId,
        ...(emergencyUntil && emergencyUntil.getTime() > now.getTime()
          ? { emergencyWindowUntil: emergencyUntil }
          : {}),
      },
    });

    await tx.menuHistory.create({
      data: {
        sourceType: "DAILY",
        targetKey: input.mealDate,
        mealType: input.mealType,
        beforeJson: existing ? { dishes: existing.dishes } : undefined,
        afterJson: { dishes: saved.dishes },
        changedById: input.adminUserId,
        changedAt: now,
      },
    });

    await auditLogRepository.insert(
      {
        actorId: input.adminUserId,
        actorRole: Role.ADMIN,
        action: "MENU_DAILY_UPDATED",
        targetType: "MenuItem",
        targetId: saved.id,
        beforeJson: existing ? { dishes: existing.dishes } : null,
        afterJson: {
          mealDate: saved.mealDate,
          mealType: saved.mealType,
          dishes: saved.dishes,
          alreadyCancelledCount,
        },
        ipAddress: input.ipAddress,
        createdAt: now,
      },
      tx
    );

    const outbox = await recordRealtimeEventsInTx(tx, [
      {
        channel: broadcastStudentsChannel(),
        eventType: "menu.daily_updated",
        entityType: "MenuItem",
        entityId: saved.id,
        payload: {
          mealDate: saved.mealDate,
          mealType: saved.mealType,
          dishes: saved.dishes,
        },
        createdAt: now,
      },
      {
        channel: adminChannel(),
        eventType: "menu.daily_updated",
        entityType: "MenuItem",
        entityId: saved.id,
        payload: {
          mealDate: saved.mealDate,
          mealType: saved.mealType,
          dishes: saved.dishes,
        },
        createdAt: now,
      },
    ]);

    return { updated: saved, events: outbox };
  });

  dispatchCommittedRealtimeEvents(events);

  if (alreadyCancelledCount > 0 && input.mealDate >= toIstDateString(now)) {
    const approvedStudents = await prisma.studentProfile.findMany({
      where: { approvalStatus: ApprovalStatus.APPROVED },
      select: { userId: true },
    });
    if (approvedStudents.length > 0) {
      await Promise.all(
        approvedStudents.map((s) =>
          sendNotification({
            userId: s.userId,
            audience: "STUDENT",
            type: "MENU_UPDATED",
            payloadJson: { mealDate: input.mealDate, mealType: input.mealType },
            title: `Menu Updated: ${input.mealDate} ${input.mealType}`,
            body: `Updated veg menu: ${displayDishes.join(", ")}. A temporary window is open to cancel or un-cancel.`,
            sendEmail: false,
          })
        )
      );
    }
  }

  return {
    menuItem: updated,
    alreadyCancelledCount,
    warning:
      alreadyCancelledCount > 0
        ? `${alreadyCancelledCount} student(s) had already cancelled this meal. Students have been notified with a short cancel/un-cancel window.`
        : null,
  };
}

export async function upsertWeeklyTemplate(input: {
  adminUserId: string;
  dayOfWeek: number;
  mealType: MealType;
  dishes: string[];
  ipAddress: string;
}) {
  if (input.dayOfWeek < 0 || input.dayOfWeek > 6) {
    throw new BadRequestError("dayOfWeek must be between 0 (Sunday) and 6 (Saturday).");
  }
  const { displayDishes, normalizedDishes } = normalizeDishList(input.dishes);
  if (displayDishes.length === 0) {
    throw new BadRequestError("At least one veg dish name is required.");
  }

  const { saved, events } = await prisma.$transaction(async (tx) => {
    const existing = await tx.menuTemplate.findUnique({
      where: { dayOfWeek_mealType: { dayOfWeek: input.dayOfWeek, mealType: input.mealType } },
    });

    const row = await tx.menuTemplate.upsert({
      where: { dayOfWeek_mealType: { dayOfWeek: input.dayOfWeek, mealType: input.mealType } },
      update: {
        dishes: displayDishes,
        normalizedDishes,
        updatedById: input.adminUserId,
      },
      create: {
        dayOfWeek: input.dayOfWeek,
        mealType: input.mealType,
        dishes: displayDishes,
        normalizedDishes,
        updatedById: input.adminUserId,
      },
    });

    await tx.menuHistory.create({
      data: {
        sourceType: "WEEKLY_TEMPLATE",
        targetKey: String(input.dayOfWeek),
        mealType: input.mealType,
        beforeJson: existing ? { dishes: existing.dishes } : undefined,
        afterJson: { dishes: row.dishes },
        changedById: input.adminUserId,
      },
    });

    await auditLogRepository.insert(
      {
        actorId: input.adminUserId,
        actorRole: Role.ADMIN,
        action: "MENU_TEMPLATE_UPDATED",
        targetType: "MenuTemplate",
        targetId: row.id,
        afterJson: { dayOfWeek: row.dayOfWeek, mealType: row.mealType, dishes: row.dishes },
        ipAddress: input.ipAddress,
      },
      tx
    );

    const outbox = await recordRealtimeEventsInTx(tx, [
      {
        channel: broadcastStudentsChannel(),
        eventType: "menu.template_updated",
        entityType: "MenuTemplate",
        entityId: row.id,
        payload: { dayOfWeek: row.dayOfWeek, mealType: row.mealType, dishes: row.dishes },
      },
      {
        channel: adminChannel(),
        eventType: "menu.template_updated",
        entityType: "MenuTemplate",
        entityId: row.id,
        payload: { dayOfWeek: row.dayOfWeek, mealType: row.mealType },
      },
    ]);

    return { saved: row, events: outbox };
  });

  dispatchCommittedRealtimeEvents(events);
  return saved;
}

export async function upsertMenuCycle(input: {
  adminUserId: string;
  cycleLength: number;
  anchorDate: string;
  entries: Array<{ dayIndex: number; mealType: MealType; dishes: string[] }>;
  ipAddress: string;
}) {
  if (input.cycleLength < 2 || input.cycleLength > 30) {
    throw new BadRequestError("Cycle length must be between 2 and 30 days.");
  }

  const { created, events } = await prisma.$transaction(async (tx) => {
    await tx.menuCycle.deleteMany({});
    const rows = [];

    for (const entry of input.entries) {
      if (entry.dayIndex < 0 || entry.dayIndex >= input.cycleLength) {
        throw new BadRequestError(`dayIndex ${entry.dayIndex} out of range for cycle length.`);
      }
      const { displayDishes, normalizedDishes } = normalizeDishList(entry.dishes);
      if (displayDishes.length === 0) continue;

      const row = await tx.menuCycle.create({
        data: {
          cycleLength: input.cycleLength,
          dayIndex: entry.dayIndex,
          mealType: entry.mealType,
          dishes: displayDishes,
          normalizedDishes,
          anchorDate: input.anchorDate,
          updatedById: input.adminUserId,
        },
      });
      rows.push(row);
    }

    await tx.menuHistory.create({
      data: {
        sourceType: "CYCLE",
        targetKey: `${input.anchorDate}:${input.cycleLength}d`,
        mealType: rows[0]?.mealType ?? MealType.BREAKFAST,
        afterJson: {
          cycleLength: input.cycleLength,
          anchorDate: input.anchorDate,
          entryCount: rows.length,
        },
        changedById: input.adminUserId,
      },
    });

    await auditLogRepository.insert(
      {
        actorId: input.adminUserId,
        actorRole: Role.ADMIN,
        action: "MENU_CYCLE_UPDATED",
        targetType: "MenuCycle",
        targetId: input.anchorDate,
        afterJson: { cycleLength: input.cycleLength, entryCount: rows.length },
        ipAddress: input.ipAddress,
      },
      tx
    );

    const outbox = await recordRealtimeEventsInTx(tx, [
      {
        channel: broadcastStudentsChannel(),
        eventType: "menu.cycle_updated",
        entityType: "MenuCycle",
        entityId: input.anchorDate,
        payload: { anchorDate: input.anchorDate, cycleLength: input.cycleLength },
      },
      {
        channel: adminChannel(),
        eventType: "menu.cycle_updated",
        entityType: "MenuCycle",
        entityId: input.anchorDate,
        payload: { anchorDate: input.anchorDate, cycleLength: input.cycleLength },
      },
    ]);

    return { created: rows, events: outbox };
  });

  dispatchCommittedRealtimeEvents(events);
  return created;
}

export async function listMenuHistory(limit = 50) {
  return prisma.menuHistory.findMany({
    orderBy: { changedAt: "desc" },
    take: limit,
  });
}
