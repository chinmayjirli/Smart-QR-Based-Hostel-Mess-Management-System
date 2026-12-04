import { OtpPurpose } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import {
  issueOtp,
  OTP_EXPIRY_MS,
  OTP_MAX_PER_HOUR,
  OTP_RESEND_COOLDOWN_MS,
  type OtpRepoLike,
  verifyOtp,
} from "../otp.service";

function createInMemoryOtpRepo(): OtpRepoLike {
  const rows: Array<{
    id: string;
    email: string;
    purpose: OtpPurpose;
    codeHash: string;
    attempts: number;
    maxAttempts: number;
    expiresAt: Date;
    consumedAt: Date | null;
    createdAt: Date;
  }> = [];

  return {
    async countIssuedSince(email, since) {
      return rows.filter((r) => r.email === email && r.createdAt >= since).length;
    },
    async findLatestByEmailAndPurpose(email, purpose) {
      const matching = rows.filter((r) => r.email === email && r.purpose === purpose);
      return matching.at(-1) ?? null;
    },
    async invalidateActiveOtps(email, purpose, now) {
      for (const r of rows) {
        if (r.email === email && r.purpose === purpose && r.consumedAt === null) {
          r.consumedAt = now;
        }
      }
    },
    async createOtp(data) {
      const rec = {
        id: `otp_${rows.length + 1}`,
        email: data.email,
        purpose: data.purpose,
        codeHash: data.codeHash,
        attempts: 0,
        maxAttempts: data.maxAttempts ?? 3,
        expiresAt: data.expiresAt,
        consumedAt: null,
        createdAt: new Date(data.expiresAt.getTime() - OTP_EXPIRY_MS),
      };
      rows.push(rec);
      return rec;
    },
    async incrementAttempts(id) {
      const rec = rows.find((r) => r.id === id)!;
      rec.attempts += 1;
      return rec;
    },
    async markConsumed(id, now) {
      const rec = rows.find((r) => r.id === id)!;
      rec.consumedAt = now;
      return rec;
    },
  };
}

describe("otp.service", () => {
  it("issues 6-digit OTP, enforces 60s resend cooldown, and caps at 5 per hour", async () => {
    const otpRepo = createInMemoryOtpRepo();
    const sendEmail = vi.fn().mockResolvedValue({ delivered: true, provider: "brevo" });
    const baseTime = new Date("2026-12-04T06:00:00.000Z");

    const first = await issueOtp(
      { email: "student@example.edu", purpose: OtpPurpose.LOGIN, now: baseTime },
      { otpRepo, emailProvider: { sendEmail } }
    );
    expect(first.devCode).toMatch(/^\d{6}$/);
    expect(sendEmail).toHaveBeenCalledTimes(1);

    // Resend within 60s blocked
    await expect(
      issueOtp(
        {
          email: "student@example.edu",
          purpose: OtpPurpose.LOGIN,
          now: new Date(baseTime.getTime() + OTP_RESEND_COOLDOWN_MS - 1000),
        },
        { otpRepo, emailProvider: { sendEmail } }
      )
    ).rejects.toThrow(/wait/i);

    // Issue 4 more spaced by 65s each (total 5 in the hour)
    for (let i = 1; i < OTP_MAX_PER_HOUR; i++) {
      await issueOtp(
        {
          email: "student@example.edu",
          purpose: OtpPurpose.LOGIN,
          now: new Date(baseTime.getTime() + i * 65_000),
        },
        { otpRepo, emailProvider: { sendEmail } }
      );
    }

    // 6th OTP within same hour rejected
    await expect(
      issueOtp(
        {
          email: "student@example.edu",
          purpose: OtpPurpose.LOGIN,
          now: new Date(baseTime.getTime() + 5 * 65_000),
        },
        { otpRepo, emailProvider: { sendEmail } }
      )
    ).rejects.toThrow(/5 OTP/i);
  });

  it("enforces 5-minute expiry and maximum 3 verification attempts per OTP", async () => {
    const otpRepo = createInMemoryOtpRepo();
    const sendEmail = vi.fn().mockResolvedValue({ delivered: true, provider: "brevo" });
    const t0 = new Date("2026-12-04T06:00:00.000Z");

    const issued = await issueOtp(
      { email: "a@example.edu", purpose: OtpPurpose.REGISTRATION, now: t0 },
      { otpRepo, emailProvider: { sendEmail } }
    );
    const wrongCode = issued.devCode === "000000" ? "111111" : "000000";

    // Attempt 1 & 2 fail with remaining attempts
    await expect(
      verifyOtp(
        { email: "a@example.edu", purpose: OtpPurpose.REGISTRATION, code: wrongCode, now: t0 },
        otpRepo
      )
    ).rejects.toThrow(/2 attempt/i);

    await expect(
      verifyOtp(
        { email: "a@example.edu", purpose: OtpPurpose.REGISTRATION, code: wrongCode, now: t0 },
        otpRepo
      )
    ).rejects.toThrow(/1 attempt/i);

    // Attempt 3 exhausts and consumes the OTP
    await expect(
      verifyOtp(
        { email: "a@example.edu", purpose: OtpPurpose.REGISTRATION, code: wrongCode, now: t0 },
        otpRepo
      )
    ).rejects.toThrow(/Maximum OTP attempts exceeded/i);

    // Even the real code now fails because OTP is consumed
    await expect(
      verifyOtp(
        {
          email: "a@example.edu",
          purpose: OtpPurpose.REGISTRATION,
          code: issued.devCode!,
          now: t0,
        },
        otpRepo
      )
    ).rejects.toThrow(/Invalid or expired/i);

    // Expiry check after 5 minutes
    const t1 = new Date(t0.getTime() + 120_000);
    const second = await issueOtp(
      { email: "b@example.edu", purpose: OtpPurpose.REGISTRATION, now: t1 },
      { otpRepo, emailProvider: { sendEmail } }
    );
    await expect(
      verifyOtp(
        {
          email: "b@example.edu",
          purpose: OtpPurpose.REGISTRATION,
          code: second.devCode!,
          now: new Date(t1.getTime() + OTP_EXPIRY_MS),
        },
        otpRepo
      )
    ).rejects.toThrow(/expired/i);
  });

  it("surfaces demoOtpCode ONLY in non-production DEMO_MODE when Brevo falls back to dev-noop", async () => {
    const otpRepo = createInMemoryOtpRepo();
    const prevNode = process.env.NODE_ENV;
    const prevDemo = process.env.DEMO_MODE;
    try {
      (process.env as Record<string, string | undefined>).NODE_ENV = "development";
      process.env.DEMO_MODE = "true";

      const devNoopRes = await issueOtp(
        { email: "demo-noop@example.edu", purpose: OtpPurpose.REGISTRATION },
        {
          otpRepo,
          emailProvider: {
            sendEmail: vi.fn().mockResolvedValue({ delivered: false, provider: "dev-noop" }),
          },
        }
      );
      expect(devNoopRes.demoOtpCode).toMatch(/^\d{6}$/);

      const brevoRes = await issueOtp(
        { email: "demo-brevo@example.edu", purpose: OtpPurpose.REGISTRATION },
        {
          otpRepo,
          emailProvider: {
            sendEmail: vi.fn().mockResolvedValue({ delivered: true, provider: "brevo" }),
          },
        }
      );
      expect(brevoRes.demoOtpCode).toBeUndefined();

      (process.env as Record<string, string | undefined>).NODE_ENV = "production";
      const prodRes = await issueOtp(
        { email: "prod@example.edu", purpose: OtpPurpose.REGISTRATION },
        {
          otpRepo,
          emailProvider: {
            sendEmail: vi.fn().mockResolvedValue({ delivered: false, provider: "dev-noop" }),
          },
        }
      );
      expect(prodRes.demoOtpCode).toBeUndefined();
      expect(prodRes.devCode).toBeUndefined();
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevNode;
      process.env.DEMO_MODE = prevDemo;
    }
  });
});
