import { ApprovalStatus, PlanType, Role } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { hashPassword, sha256Hex } from "@/lib/security/crypto";

vi.mock("@/repositories/rate-limit.repository", () => {
  const store = new Map<
    string,
    { id: string; key: string; count: number; windowStart: Date; lockedUntil: Date | null }
  >();
  return {
    rateLimitRepository: {
      findByKey: vi.fn(async (key: string) => store.get(key) ?? null),
      upsertWindowCount: vi.fn(async (key: string, windowMs: number, now: Date = new Date()) => {
        const existing = store.get(key);
        if (!existing || now.getTime() - existing.windowStart.getTime() >= windowMs) {
          const rec = { id: key, key, count: 1, windowStart: now, lockedUntil: null };
          store.set(key, rec);
          return rec;
        }
        existing.count += 1;
        return existing;
      }),
      setLockout: vi.fn(
        async (key: string, lockedUntil: Date, count: number, windowStart: Date) => {
          const rec = { id: key, key, count, windowStart, lockedUntil };
          store.set(key, rec);
          return rec;
        }
      ),
      clearKey: vi.fn(async (key: string) => {
        store.delete(key);
      }),
    },
  };
});

const otpMockStore: Array<{ id: string; email: string; codeHash: string }> = [];

vi.mock("@/repositories/otp.repository", () => ({
  otpRepository: {
    countIssuedSince: vi.fn(async () => 0),
    findLatestByEmailAndPurpose: vi.fn(async () => null),
    invalidateActiveOtps: vi.fn(async () => undefined),
    createOtp: vi.fn(async (data: { email: string; codeHash: string }) => {
      const rec = { id: "otp_1", email: data.email, codeHash: data.codeHash };
      otpMockStore.push(rec);
      return rec;
    }),
    incrementAttempts: vi.fn(),
    markConsumed: vi.fn(),
  },
}));

vi.mock("@/repositories/audit-log.repository", () => ({
  auditLogRepository: {
    insert: vi.fn(async () => ({ id: "audit_1" })),
  },
}));

const mockUsers = new Map<string, Record<string, unknown>>();
const mockTrustedTokens = new Set<string>();

vi.mock("@/repositories/user.repository", () => ({
  userRepository: {
    findByEmail: vi.fn(async (email: string) => mockUsers.get(email) ?? null),
    findById: vi.fn(
      async (id: string) => Array.from(mockUsers.values()).find((u) => u.id === id) ?? null
    ),
    findValidTrustedDevice: vi.fn(async (userId: string, tokenHash: string) => {
      return mockTrustedTokens.has(`${userId}:${tokenHash}`) ? { id: "td_1" } : null;
    }),
    touchTrustedDevice: vi.fn(async () => undefined),
    updateLastLogin: vi.fn(async () => undefined),
  },
}));

import { loginWithPassword } from "../auth.service";

describe("auth.service login rules", () => {
  beforeEach(async () => {
    mockUsers.clear();
    mockTrustedTokens.clear();
    otpMockStore.length = 0;

    const pwHash = await hashPassword("CorrectPass123!");
    mockUsers.set("student@example.edu", {
      id: "user_student",
      email: "student@example.edu",
      name: "Student One",
      passwordHash: pwHash,
      role: Role.STUDENT,
      isActive: true,
      sessionVersion: 1,
      emailVerifiedAt: new Date(),
      studentProfile: {
        id: "prof_1",
        approvalStatus: ApprovalStatus.APPROVED,
        preferredPlanType: PlanType.MONTHLY,
      },
    });
    mockUsers.set("admin@example.edu", {
      id: "user_admin",
      email: "admin@example.edu",
      name: "Admin One",
      passwordHash: pwHash,
      role: Role.ADMIN,
      isActive: true,
      sessionVersion: 1,
      emailVerifiedAt: new Date(),
      studentProfile: null,
    });
  });

  it("returns generic error on unknown email or wrong password (no email enumeration)", async () => {
    await expect(
      loginWithPassword({
        email: "nobody@example.edu",
        password: "WrongPassword",
        trustedDeviceCookie: null,
        ipAddress: "127.0.0.1",
      })
    ).rejects.toThrow("Invalid email or password.");

    await expect(
      loginWithPassword({
        email: "student@example.edu",
        password: "WrongPassword",
        trustedDeviceCookie: null,
        ipAddress: "127.0.0.1",
      })
    ).rejects.toThrow("Invalid email or password.");
  });

  it("allows student login without OTP when trusted device cookie is valid", async () => {
    const rawCookie = "trusted-device-secret-token";
    mockTrustedTokens.add(`user_student:${sha256Hex(rawCookie)}`);

    const res = await loginWithPassword({
      email: "student@example.edu",
      password: "CorrectPass123!",
      trustedDeviceCookie: rawCookie,
      ipAddress: "127.0.0.1",
    });

    expect(res.requiresOtp).toBe(false);
    if (!res.requiresOtp) {
      expect(res.role).toBe(Role.STUDENT);
    }
  });

  it("ALWAYS requires OTP for admin login even if a trusted device cookie is supplied", async () => {
    const rawCookie = "trusted-device-secret-token";
    mockTrustedTokens.add(`user_admin:${sha256Hex(rawCookie)}`);

    const res = await loginWithPassword({
      email: "admin@example.edu",
      password: "CorrectPass123!",
      trustedDeviceCookie: rawCookie,
      ipAddress: "127.0.0.1",
    });

    expect(res.requiresOtp).toBe(true);
    expect(res.role).toBe(Role.ADMIN);
  });
});
