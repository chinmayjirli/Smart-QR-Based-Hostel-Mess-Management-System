import { PlanType } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";

export const settingsRepository = {
  async findEffectiveMealSetting(istDate: string) {
    return prisma.mealSetting.findFirst({
      where: { effectiveFrom: { lte: istDate } },
      orderBy: { effectiveFrom: "desc" },
    });
  },

  async listMealSettings() {
    return prisma.mealSetting.findMany({
      orderBy: { effectiveFrom: "desc" },
      take: 20,
    });
  },

  async upsertMealSetting(data: {
    effectiveFrom: string;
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
    defaultPlanType: PlanType;
    emailAdminOnNewReg: boolean;
    createdById: string;
  }) {
    return prisma.mealSetting.upsert({
      where: { effectiveFrom: data.effectiveFrom },
      update: {
        breakfastStartMin: data.breakfastStartMin,
        breakfastEndMin: data.breakfastEndMin,
        lunchStartMin: data.lunchStartMin,
        lunchEndMin: data.lunchEndMin,
        dinnerStartMin: data.dinnerStartMin,
        dinnerEndMin: data.dinnerEndMin,
        cutoffMinutesBefore: data.cutoffMinutesBefore,
        guestCutoffMinutesBefore: data.guestCutoffMinutesBefore,
        maxGuestsPerHostPerMeal: data.maxGuestsPerHostPerMeal,
        refundValuePaise: data.refundValuePaise,
        guestMealFeePaise: data.guestMealFeePaise,
        defaultPlanType: data.defaultPlanType,
        emailAdminOnNewReg: data.emailAdminOnNewReg,
        createdById: data.createdById,
      },
      create: data,
    });
  },

  async listTerms() {
    return prisma.term.findMany({
      orderBy: { startDate: "desc" },
    });
  },

  async upsertTerm(data: {
    id?: string;
    name: string;
    startDate: string;
    endDate: string;
    isActive: boolean;
    createdById: string;
  }) {
    return prisma.$transaction(async (tx) => {
      if (data.isActive) {
        await tx.term.updateMany({
          where: { isActive: true, ...(data.id ? { id: { not: data.id } } : {}) },
          data: { isActive: false },
        });
      }

      if (data.id) {
        return tx.term.update({
          where: { id: data.id },
          data: {
            name: data.name,
            startDate: data.startDate,
            endDate: data.endDate,
            isActive: data.isActive,
          },
        });
      }

      return tx.term.create({
        data: {
          name: data.name,
          startDate: data.startDate,
          endDate: data.endDate,
          isActive: data.isActive,
          createdById: data.createdById,
        },
      });
    });
  },
};
