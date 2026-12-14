import { PlanType, Role } from "@prisma/client";
import { isDemoMode } from "@/lib/env";
import { BadRequestError } from "@/lib/errors";
import { addIstDays, toIstDateString } from "@/lib/time/ist";
import { auditLogRepository } from "@/repositories/audit-log.repository";
import { planRepository } from "@/repositories/plan.repository";
import { settingsRepository } from "@/repositories/settings.repository";
import { commitAndEmitRealtimeEvents } from "@/services/realtime.service";

export async function listPlans() {
  return planRepository.listAll();
}

export async function updatePlan(input: {
  adminUserId: string;
  type: PlanType;
  name: string;
  durationDays: number;
  feePaise: number;
  graceDays: number;
  isActive: boolean;
  ipAddress: string;
}) {
  const before = await planRepository.findByType(input.type);
  const enforcedDuration = input.type === PlanType.MONTHLY ? 30 : input.durationDays;

  const updated = await planRepository.upsertPlan({
    type: input.type,
    name: input.name.trim(),
    durationDays: enforcedDuration,
    feePaise: input.feePaise,
    graceDays: input.graceDays,
    isActive: input.isActive,
  });

  await auditLogRepository.insert({
    actorId: input.adminUserId,
    actorRole: Role.ADMIN,
    action: "PLAN_UPDATED",
    targetType: "Plan",
    targetId: updated.id,
    beforeJson: before
      ? {
          name: before.name,
          durationDays: before.durationDays,
          feePaise: before.feePaise,
          graceDays: before.graceDays,
          isActive: before.isActive,
        }
      : null,
    afterJson: {
      name: updated.name,
      durationDays: updated.durationDays,
      feePaise: updated.feePaise,
      graceDays: updated.graceDays,
      isActive: updated.isActive,
    },
    ipAddress: input.ipAddress,
  });

  await commitAndEmitRealtimeEvents([
    {
      channel: "admin",
      eventType: "settings.updated",
      entityType: "Plan",
      entityId: updated.id,
      payload: {
        kind: "plan",
        planType: updated.type,
        feePaise: updated.feePaise,
        durationDays: updated.durationDays,
        isActive: updated.isActive,
      },
    },
    {
      channel: "broadcast:students",
      eventType: "settings.updated",
      entityType: "Plan",
      entityId: updated.id,
      payload: {
        kind: "plan",
        planType: updated.type,
        feePaise: updated.feePaise,
        durationDays: updated.durationDays,
        isActive: updated.isActive,
      },
    },
  ]);

  return updated;
}

export async function getActiveMealSettings(istDate: string = toIstDateString()) {
  const setting = await settingsRepository.findEffectiveMealSetting(istDate);
  if (setting) return setting;

  return {
    id: "default",
    effectiveFrom: "2026-01-01",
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
    defaultPlanType: PlanType.MONTHLY,
    emailAdminOnNewReg: false,
    createdById: null,
    createdAt: new Date(),
  };
}

export async function listMealSettings() {
  return settingsRepository.listMealSettings();
}

export async function updateMealSettings(input: {
  adminUserId: string;
  effectiveFrom?: string;
  breakfastStartMin: number;
  breakfastEndMin: number;
  lunchStartMin: number;
  lunchEndMin: number;
  dinnerStartMin: number;
  dinnerEndMin: number;
  cutoffMinutesBefore: number;
  guestCutoffMinutesBefore: number;
  maxGuestsPerHostPerMeal: number;
  refundValuePaise: number;
  guestMealFeePaise: number;
  defaultPlanType?: PlanType;
  emailAdminOnNewReg?: boolean;
  ipAddress: string;
  now?: Date;
}) {
  if (
    input.breakfastEndMin <= input.breakfastStartMin ||
    input.lunchEndMin <= input.lunchStartMin ||
    input.dinnerEndMin <= input.dinnerStartMin
  ) {
    throw new BadRequestError("Each meal end time must be strictly after its start time.");
  }

  const todayIst = toIstDateString(input.now ?? new Date());
  const tomorrowIst = addIstDays(todayIst, 1);
  const effectiveFrom = input.effectiveFrom ?? tomorrowIst;

  if (!isDemoMode() && effectiveFrom < tomorrowIst) {
    throw new BadRequestError(
      `Meal timing changes apply from the next IST day (${tomorrowIst}) or later.`
    );
  }

  const updated = await settingsRepository.upsertMealSetting({
    effectiveFrom,
    breakfastStartMin: input.breakfastStartMin,
    breakfastEndMin: input.breakfastEndMin,
    lunchStartMin: input.lunchStartMin,
    lunchEndMin: input.lunchEndMin,
    dinnerStartMin: input.dinnerStartMin,
    dinnerEndMin: input.dinnerEndMin,
    cutoffMinutesBefore: input.cutoffMinutesBefore,
    guestCutoffMinutesBefore: input.guestCutoffMinutesBefore,
    maxGuestsPerHostPerMeal: input.maxGuestsPerHostPerMeal,
    refundValuePaise: input.refundValuePaise,
    guestMealFeePaise: input.guestMealFeePaise,
    defaultPlanType: input.defaultPlanType ?? PlanType.MONTHLY,
    emailAdminOnNewReg: input.emailAdminOnNewReg ?? false,
    createdById: input.adminUserId,
  });

  await auditLogRepository.insert({
    actorId: input.adminUserId,
    actorRole: Role.ADMIN,
    action: "MEAL_SETTINGS_UPDATED",
    targetType: "MealSetting",
    targetId: updated.id,
    afterJson: {
      effectiveFrom: updated.effectiveFrom,
      refundValuePaise: updated.refundValuePaise,
      cutoffMinutesBefore: updated.cutoffMinutesBefore,
      guestCutoffMinutesBefore: updated.guestCutoffMinutesBefore,
      maxGuestsPerHostPerMeal: updated.maxGuestsPerHostPerMeal,
    },
    ipAddress: input.ipAddress,
  });

  await commitAndEmitRealtimeEvents([
    {
      channel: "admin",
      eventType: "settings.updated",
      entityType: "MealSettings",
      entityId: updated.id,
      payload: {
        kind: "meal_settings",
        effectiveFrom: updated.effectiveFrom,
        cutoffMinutesBefore: updated.cutoffMinutesBefore,
        refundValuePaise: updated.refundValuePaise,
        guestMealFeePaise: updated.guestMealFeePaise,
      },
    },
    {
      channel: "broadcast:students",
      eventType: "settings.updated",
      entityType: "MealSettings",
      entityId: updated.id,
      payload: {
        kind: "meal_settings",
        effectiveFrom: updated.effectiveFrom,
        cutoffMinutesBefore: updated.cutoffMinutesBefore,
        refundValuePaise: updated.refundValuePaise,
        guestMealFeePaise: updated.guestMealFeePaise,
      },
    },
  ]);

  return updated;
}

export async function listTerms() {
  return settingsRepository.listTerms();
}

export async function upsertTerm(input: {
  adminUserId: string;
  id?: string;
  name: string;
  startDate: string;
  endDate: string;
  isActive: boolean;
  ipAddress: string;
}) {
  const term = await settingsRepository.upsertTerm({
    id: input.id,
    name: input.name.trim(),
    startDate: input.startDate,
    endDate: input.endDate,
    isActive: input.isActive,
    createdById: input.adminUserId,
  });

  await auditLogRepository.insert({
    actorId: input.adminUserId,
    actorRole: Role.ADMIN,
    action: input.id ? "TERM_UPDATED" : "TERM_CREATED",
    targetType: "Term",
    targetId: term.id,
    afterJson: {
      name: term.name,
      startDate: term.startDate,
      endDate: term.endDate,
      isActive: term.isActive,
    },
    ipAddress: input.ipAddress,
  });

  await commitAndEmitRealtimeEvents([
    {
      channel: "admin",
      eventType: "settings.updated",
      entityType: "Term",
      entityId: term.id,
      payload: {
        kind: "term",
        name: term.name,
        startDate: term.startDate,
        endDate: term.endDate,
        isActive: term.isActive,
      },
    },
    {
      channel: "broadcast:students",
      eventType: "settings.updated",
      entityType: "Term",
      entityId: term.id,
      payload: {
        kind: "term",
        name: term.name,
        startDate: term.startDate,
        endDate: term.endDate,
        isActive: term.isActive,
      },
    },
  ]);

  return term;
}
