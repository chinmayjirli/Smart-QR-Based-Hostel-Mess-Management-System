import { prisma } from "@/lib/db/prisma";
import type { EmailPurpose } from "@/lib/email/types";

export const GMAIL_DAILY_TOTAL_LIMIT = 500;
export const OTP_DAILY_BUDGET = 480;
export const NOTIFICATION_DAILY_BUDGET = 400;
export const QUOTA_WINDOW_MS = 24 * 60 * 60 * 1000;
export const QUOTA_EXHAUSTED_PURPOSE = "quota_exhausted";

export interface EmailQuotaStore {
  countSentLast24h(since: Date): Promise<number>;
  isMarkedExhausted(since: Date): Promise<boolean>;
  recordSent(purpose: EmailPurpose, sentAt?: Date): Promise<void>;
  markExhausted(at?: Date): Promise<void>;
}

export const prismaEmailQuotaStore: EmailQuotaStore = {
  async countSentLast24h(since: Date): Promise<number> {
    return prisma.emailLog.count({
      where: {
        sentAt: { gte: since },
        purpose: { not: QUOTA_EXHAUSTED_PURPOSE },
      },
    });
  },

  async isMarkedExhausted(since: Date): Promise<boolean> {
    const marker = await prisma.emailLog.findFirst({
      where: {
        sentAt: { gte: since },
        purpose: QUOTA_EXHAUSTED_PURPOSE,
      },
      select: { id: true },
    });
    return marker !== null;
  },

  async recordSent(purpose: EmailPurpose, sentAt: Date = new Date()): Promise<void> {
    await prisma.emailLog.create({
      data: {
        purpose,
        sentAt,
      },
    });
  },

  async markExhausted(at: Date = new Date()): Promise<void> {
    await prisma.emailLog.create({
      data: {
        purpose: QUOTA_EXHAUSTED_PURPOSE,
        sentAt: at,
      },
    });
  },
};

export interface QuotaCheckResult {
  allowed: boolean;
  sentLast24h: number;
  reason?: "daily_limit_exhausted" | "otp_budget_exhausted" | "notification_budget_exhausted";
}

/**
 * Enforces Gmail's ~500/day budget over the rolling 24-hour window.
 * Notifications stop at 400/day so OTPs always retain priority headroom up to 480/day.
 */
export async function checkEmailQuota(
  purpose: EmailPurpose,
  store: EmailQuotaStore = prismaEmailQuotaStore,
  now: Date = new Date()
): Promise<QuotaCheckResult> {
  const since = new Date(now.getTime() - QUOTA_WINDOW_MS);
  const [exhausted, sentLast24h] = await Promise.all([
    store.isMarkedExhausted(since),
    store.countSentLast24h(since),
  ]);

  if (exhausted) {
    return { allowed: false, sentLast24h, reason: "daily_limit_exhausted" };
  }

  if (purpose === "notification") {
    if (sentLast24h >= NOTIFICATION_DAILY_BUDGET) {
      return { allowed: false, sentLast24h, reason: "notification_budget_exhausted" };
    }
    return { allowed: true, sentLast24h };
  }

  if (sentLast24h >= OTP_DAILY_BUDGET) {
    return { allowed: false, sentLast24h, reason: "otp_budget_exhausted" };
  }

  return { allowed: true, sentLast24h };
}
