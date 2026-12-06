import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";

export interface AuditEntryInput {
  actorId?: string | null;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  beforeJson?: Prisma.InputJsonValue | null;
  afterJson?: Prisma.InputJsonValue | null;
  ipAddress?: string | null;
  createdAt?: Date;
}

export const auditLogRepository = {
  async insert(entry: AuditEntryInput, tx: Prisma.TransactionClient = prisma) {
    return tx.auditLog.create({
      data: {
        actorId: entry.actorId ?? null,
        actorRole: entry.actorRole,
        action: entry.action,
        targetType: entry.targetType,
        targetId: entry.targetId,
        beforeJson: entry.beforeJson ?? Prisma.JsonNull,
        afterJson: entry.afterJson ?? Prisma.JsonNull,
        ipAddress: entry.ipAddress ?? null,
        ...(entry.createdAt ? { createdAt: entry.createdAt } : {}),
      },
    });
  },

  async listRecent(limit = 100) {
    return prisma.auditLog.findMany({
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        actor: {
          select: { id: true, name: true, email: true, role: true },
        },
      },
    });
  },
};
