import { PlanType, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";

export const planRepository = {
  async listAll() {
    return prisma.plan.findMany({
      orderBy: { durationDays: "asc" },
    });
  },

  async findByType(type: PlanType, tx: Prisma.TransactionClient = prisma) {
    return tx.plan.findUnique({ where: { type } });
  },

  async upsertPlan(data: {
    type: PlanType;
    name: string;
    durationDays: number;
    feePaise: number;
    graceDays: number;
    isActive: boolean;
  }) {
    return prisma.plan.upsert({
      where: { type: data.type },
      update: {
        name: data.name,
        durationDays: data.durationDays,
        feePaise: data.feePaise,
        graceDays: data.graceDays,
        isActive: data.isActive,
      },
      create: data,
    });
  },
};
