import { Role } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { hashPassword } from "@/lib/security/crypto";

const mockAdminRows = new Map<
  string,
  { id: string; email: string; name: string; passwordHash: string; role: Role; isActive: boolean }
>();
const mockStudentProfiles = new Map<
  string,
  { id: string; userId: string; user: { id: string; email: string } }
>();

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    $transaction: vi.fn(async (cb: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        user: {
          findUnique: vi.fn(async ({ where }: { where: { id?: string; email?: string } }) => {
            if (where.id) return mockAdminRows.get(where.id) ?? null;
            if (where.email) {
              return (
                Array.from(mockAdminRows.values()).find((a) => a.email === where.email) ?? null
              );
            }
            return null;
          }),
          count: vi.fn(async () => {
            return Array.from(mockAdminRows.values()).filter(
              (a) => a.role === Role.ADMIN && a.isActive
            ).length;
          }),
          update: vi.fn(
            async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
              const admin = mockAdminRows.get(where.id);
              if (admin) {
                Object.assign(admin, data);
                return admin;
              }
              return { id: where.id, email: data.email };
            }
          ),
        },
        studentProfile: {
          findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
            return mockStudentProfiles.get(where.id) ?? null;
          }),
        },
        trustedDevice: {
          updateMany: vi.fn(async () => ({ count: 1 })),
        },
      };
      return cb(tx);
    }),
  },
}));

vi.mock("@/repositories/user.repository", () => ({
  userRepository: {
    findById: vi.fn(async (id: string) => mockAdminRows.get(id) ?? null),
    findByEmail: vi.fn(
      async (email: string) =>
        Array.from(mockAdminRows.values()).find((a) => a.email === email) ?? null
    ),
    createAdmin: vi.fn(async (data: { email: string; name: string; passwordHash: string }) => {
      const created = {
        id: `admin_${mockAdminRows.size + 1}`,
        email: data.email,
        name: data.name,
        passwordHash: data.passwordHash,
        role: Role.ADMIN,
        isActive: true,
      };
      mockAdminRows.set(created.id, created);
      return created;
    }),
  },
}));

vi.mock("@/repositories/audit-log.repository", () => ({
  auditLogRepository: {
    insert: vi.fn(async () => ({ id: "audit_1" })),
  },
}));

vi.mock("@/services/otp.service", () => ({
  issueOtp: vi.fn(async () => ({ expiresAt: new Date() })),
  verifyOtp: vi.fn(async () => undefined),
}));

import {
  addAdminAccount,
  adminUpdateStudentEmail,
  setAdminActiveStatus,
} from "../admin-management.service";

describe("admin-management.service", () => {
  beforeEach(async () => {
    mockAdminRows.clear();
    mockStudentProfiles.clear();
    const hash = await hashPassword("AdminSecret123!");
    mockAdminRows.set("admin_1", {
      id: "admin_1",
      email: "admin1@example.edu",
      name: "Admin One",
      passwordHash: hash,
      role: Role.ADMIN,
      isActive: true,
    });
    mockStudentProfiles.set("prof_1", {
      id: "prof_1",
      userId: "student_1",
      user: { id: "student_1", email: "old@example.edu" },
    });
  });

  it("prevents deactivating the last active admin", async () => {
    await expect(
      setAdminActiveStatus({
        actorAdminId: "admin_1",
        targetAdminId: "admin_1",
        adminPassword: "AdminSecret123!",
        isActive: false,
        ipAddress: "127.0.0.1",
      })
    ).rejects.toThrow(/last active admin/i);
  });

  it("allows adding a second admin after password re-entry + OTP, then deactivating one", async () => {
    const added = await addAdminAccount({
      actorAdminId: "admin_1",
      adminPassword: "AdminSecret123!",
      otpCode: "123456",
      newAdminName: "Admin Two",
      newAdminEmail: "admin2@example.edu",
      newAdminPassword: "SecondAdminPass123!",
      ipAddress: "127.0.0.1",
    });

    expect(added.email).toBe("admin2@example.edu");

    const deactivated = await setAdminActiveStatus({
      actorAdminId: "admin_1",
      targetAdminId: added.id,
      adminPassword: "AdminSecret123!",
      isActive: false,
      ipAddress: "127.0.0.1",
    });
    expect(deactivated.isActive).toBe(false);
  });

  it("supports admin-only email change and lost-email recovery", async () => {
    const res = await adminUpdateStudentEmail({
      actorAdminId: "admin_1",
      studentProfileId: "prof_1",
      newEmail: "recovered@example.edu",
      reason: "Student lost access to college inbox",
      isLostEmailRecovery: true,
      adminPassword: "AdminSecret123!",
      ipAddress: "127.0.0.1",
    });

    expect(res.oldEmail).toBe("old@example.edu");
    expect(res.newEmail).toBe("recovered@example.edu");
  });
});
