import { prisma } from "@/lib/db/prisma";

export interface RateLimitRecord {
  id: string;
  key: string;
  count: number;
  windowStart: Date;
  lockedUntil: Date | null;
}

export const rateLimitRepository = {
  async findByKey(key: string): Promise<RateLimitRecord | null> {
    return prisma.rateLimit.findUnique({ where: { key } });
  },

  async upsertWindowCount(
    key: string,
    windowMs: number,
    now: Date = new Date()
  ): Promise<RateLimitRecord> {
    return prisma.$transaction(async (tx) => {
      const existing = await tx.rateLimit.findUnique({ where: { key } });
      if (!existing || now.getTime() - existing.windowStart.getTime() >= windowMs) {
        return tx.rateLimit.upsert({
          where: { key },
          update: {
            count: 1,
            windowStart: now,
            lockedUntil: null,
          },
          create: {
            key,
            count: 1,
            windowStart: now,
            lockedUntil: null,
          },
        });
      }

      return tx.rateLimit.update({
        where: { key },
        data: {
          count: { increment: 1 },
        },
      });
    });
  },

  async setLockout(key: string, lockedUntil: Date, count: number, windowStart: Date) {
    return prisma.rateLimit.upsert({
      where: { key },
      update: { count, windowStart, lockedUntil },
      create: { key, count, windowStart, lockedUntil },
    });
  },

  async clearKey(key: string): Promise<void> {
    await prisma.rateLimit.deleteMany({ where: { key } });
  },
};
