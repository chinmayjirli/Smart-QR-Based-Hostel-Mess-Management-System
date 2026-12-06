import { OtpPurpose } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";

export const otpRepository = {
  async countIssuedSince(email: string, since: Date): Promise<number> {
    return prisma.otpCode.count({
      where: {
        email,
        createdAt: { gte: since },
      },
    });
  },

  async findLatestByEmailAndPurpose(email: string, purpose: OtpPurpose) {
    return prisma.otpCode.findFirst({
      where: { email, purpose },
      orderBy: { createdAt: "desc" },
    });
  },

  async invalidateActiveOtps(email: string, purpose: OtpPurpose, now: Date): Promise<void> {
    await prisma.otpCode.updateMany({
      where: {
        email,
        purpose,
        consumedAt: null,
      },
      data: {
        consumedAt: now,
      },
    });
  },

  async createOtp(data: {
    email: string;
    purpose: OtpPurpose;
    codeHash: string;
    expiresAt: Date;
    maxAttempts?: number;
  }) {
    return prisma.otpCode.create({
      data: {
        email: data.email,
        purpose: data.purpose,
        codeHash: data.codeHash,
        expiresAt: data.expiresAt,
        maxAttempts: data.maxAttempts ?? 3,
      },
    });
  },

  async incrementAttempts(id: string) {
    return prisma.otpCode.update({
      where: { id },
      data: { attempts: { increment: 1 } },
    });
  },

  async markConsumed(id: string, now: Date) {
    return prisma.otpCode.update({
      where: { id },
      data: { consumedAt: now },
    });
  },
};
