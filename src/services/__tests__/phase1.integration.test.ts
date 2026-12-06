import { ApprovalStatus, PaymentMode, PlanType, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getAdminNotifications } from "@/app/api/admin/notifications/route";
import { GET as getStudentStatus } from "@/app/api/student/status/route";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { ConflictError, TooManyRequestsError } from "@/lib/errors";
import { encryptPhone, hashPassword } from "@/lib/security/crypto";
import {
  ACCOUNT_LOCKOUT_MS,
  assertAccountNotLocked,
  clearPasswordFailures,
  enforceIpRateLimit,
  MAX_PASSWORD_FAILURES,
  recordPasswordFailure,
} from "@/lib/security/rate-limit";
import { auditLogRepository } from "@/repositories/audit-log.repository";
import { userRepository } from "@/repositories/user.repository";
import {
  approvePendingStudent,
  reapplyRejectedStudent,
  rejectPendingStudent,
  voidApprovalSubscription,
} from "@/services/approval.service";
import { registerStudent } from "@/services/auth.service";

let mockedSessionCookie: string | undefined;

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) =>
      name === SESSION_COOKIE_NAME && mockedSessionCookie
        ? { value: mockedSessionCookie }
        : undefined,
  })),
}));

vi.mock("@/lib/storage/photo", () => ({
  processStudentPhoto: vi.fn(async () => ({
    thumbBuffer: Buffer.from("thumb"),
    fullBuffer: Buffer.from("full"),
  })),
  storeStudentPhotos: vi.fn(async () => ({
    thumbPath: "students/test/thumb.webp",
    fullPath: "students/test/full.webp",
  })),
  createSignedPhotoUrl: vi.fn(
    async (p: string) => `/api/files/photo?path=${encodeURIComponent(p)}`
  ),
}));

async function resetTestDatabase() {
  // Truncate all tables except audit_log (which is insert-only via trigger).
  // Use a separate clean slate for other tables and restart mess_id_seq.
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      "trusted_devices",
      "rate_limits",
      "otp_codes",
      "complaints",
      "ratings",
      "notifications",
      "refunds",
      "guests",
      "qr_passes",
      "meal_snapshots",
      "cancellations",
      "menu_history",
      "menu_cycles",
      "menu_templates",
      "menu_items",
      "terms",
      "meal_settings",
      "subscriptions",
      "plans",
      "student_profiles",
      "users"
    RESTART IDENTITY CASCADE;
  `);
  await prisma.$executeRawUnsafe(`ALTER SEQUENCE "mess_id_seq" RESTART WITH 1;`);
}

async function seedAdminAndPlans() {
  const pwHash = await hashPassword("AdminTestPass123!");
  const admin1 = await prisma.user.create({
    data: {
      email: "admin1@test.edu",
      name: "Admin One",
      passwordHash: pwHash,
      role: Role.ADMIN,
      isActive: true,
      emailVerifiedAt: new Date(),
    },
  });
  const admin2 = await prisma.user.create({
    data: {
      email: "admin2@test.edu",
      name: "Admin Two",
      passwordHash: pwHash,
      role: Role.ADMIN,
      isActive: true,
      emailVerifiedAt: new Date(),
    },
  });

  await prisma.plan.create({
    data: {
      type: PlanType.MONTHLY,
      name: "Monthly",
      durationDays: 30,
      feePaise: 300000,
      graceDays: 5,
      isActive: true,
    },
  });

  return { admin1, admin2, adminPassword: "AdminTestPass123!" };
}

async function createPendingStudent(email: string, usn: string) {
  return userRepository.createStudentWithProfile({
    email,
    name: `Student ${usn}`,
    passwordHash: await hashPassword("StudentPass123!"),
    usn,
    roomNumber: "B-101",
    phoneEncrypted: encryptPhone("9876543210"),
    photoThumbPath: "students/00000000000000000000000000000001/thumb.webp",
    photoFullPath: "students/00000000000000000000000000000001/full.webp",
    consentAcceptedAt: new Date(),
  });
}

describe("Phase 1 Real-PostgreSQL Integration Tests", () => {
  beforeEach(async () => {
    await resetTestDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("enforces concurrent approval first-action-wins in PostgreSQL", async () => {
    const { admin1, admin2 } = await seedAdminAndPlans();
    const { profile } = await createPendingStudent("concurrent@test.edu", "1MS23CS101");

    const results = await Promise.allSettled([
      approvePendingStudent({
        profileId: profile.id,
        adminUserId: admin1.id,
        planType: PlanType.MONTHLY,
        amountPaidPaise: 300000,
        paymentMode: PaymentMode.UPI,
        startDate: "2026-12-01",
        ipAddress: "127.0.0.1",
      }),
      approvePendingStudent({
        profileId: profile.id,
        adminUserId: admin2.id,
        planType: PlanType.MONTHLY,
        amountPaidPaise: 300000,
        paymentMode: PaymentMode.CASH,
        startDate: "2026-12-01",
        ipAddress: "127.0.0.1",
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    if (rejected[0]?.status === "rejected") {
      expect(rejected[0].reason).toBeInstanceOf(ConflictError);
    }

    const subs = await prisma.subscription.findMany({ where: { studentId: profile.id } });
    expect(subs).toHaveLength(1);
  });

  it("enforces unique email/USN constraints and allows reuse only after reject-and-release-USN", async () => {
    const { admin1 } = await seedAdminAndPlans();
    const first = await createPendingStudent("s1@test.edu", "1MS23CS201");

    // Duplicate email rejected by PostgreSQL unique constraint
    await expect(createPendingStudent("s1@test.edu", "1MS23CS202")).rejects.toThrow();

    // Duplicate USN rejected by PostgreSQL unique constraint
    await expect(createPendingStudent("s2@test.edu", "1MS23CS201")).rejects.toThrow();

    // Reject and release USN
    await rejectPendingStudent({
      profileId: first.profile.id,
      adminUserId: admin1.id,
      reason: "Wrong USN entered",
      releaseUsn: true,
      ipAddress: "127.0.0.1",
    });

    const updatedFirst = await prisma.studentProfile.findUnique({
      where: { id: first.profile.id },
    });
    expect(updatedFirst?.usn).toBeNull();
    expect(updatedFirst?.releasedUsn).toBe("1MS23CS201");

    // Another student can now register with released USN 1MS23CS201
    const second = await createPendingStudent("s2@test.edu", "1MS23CS201");
    expect(second.profile.usn).toBe("1MS23CS201");
  });

  it("generates unique MESS IDs from PostgreSQL sequence and never reuses them", async () => {
    const { admin1, adminPassword } = await seedAdminAndPlans();
    const s1 = await createPendingStudent("m1@test.edu", "1MS23CS301");
    const s2 = await createPendingStudent("m2@test.edu", "1MS23CS302");

    const a1 = await approvePendingStudent({
      profileId: s1.profile.id,
      adminUserId: admin1.id,
      planType: PlanType.MONTHLY,
      amountPaidPaise: 300000,
      paymentMode: PaymentMode.UPI,
      startDate: "2026-12-01",
      ipAddress: "127.0.0.1",
    });
    expect(a1.messId).toBe("MESS-0001");

    // Void approval, then re-approve same student -> keeps MESS-0001
    await voidApprovalSubscription({
      profileId: s1.profile.id,
      subscriptionId: a1.subscription.id,
      adminUserId: admin1.id,
      adminPassword,
      reason: "Correction",
      newStatus: ApprovalStatus.PENDING,
      ipAddress: "127.0.0.1",
    });

    const a1Again = await approvePendingStudent({
      profileId: s1.profile.id,
      adminUserId: admin1.id,
      planType: PlanType.MONTHLY,
      amountPaidPaise: 300000,
      paymentMode: PaymentMode.CASH,
      startDate: "2026-12-01",
      ipAddress: "127.0.0.1",
    });
    expect(a1Again.messId).toBe("MESS-0001");

    // Next student receives MESS-0002 (never MESS-0001)
    const a2 = await approvePendingStudent({
      profileId: s2.profile.id,
      adminUserId: admin1.id,
      planType: PlanType.MONTHLY,
      amountPaidPaise: 300000,
      paymentMode: PaymentMode.UPI,
      startDate: "2026-12-01",
      ipAddress: "127.0.0.1",
    });
    expect(a2.messId).toBe("MESS-0002");
  });

  it("blocks UPDATE and DELETE on audit_log via PostgreSQL trigger", async () => {
    const entry = await auditLogRepository.insert({
      actorRole: Role.ADMIN,
      action: "TEST_AUDIT_EVENT",
      targetType: "System",
      targetId: "sys_1",
      afterJson: { verified: true },
    });

    await expect(
      prisma.$executeRawUnsafe(
        `UPDATE "audit_log" SET "action" = 'TAMPERED' WHERE "id" = $1`,
        entry.id
      )
    ).rejects.toThrow(/insert-only/i);

    await expect(
      prisma.$executeRawUnsafe(`DELETE FROM "audit_log" WHERE "id" = $1`, entry.id)
    ).rejects.toThrow(/insert-only/i);
  });

  it("persists rate-limit and 15-minute lockout counters in PostgreSQL rate_limits table", async () => {
    const t0 = new Date("2026-12-04T08:00:00.000Z");

    for (let i = 1; i < MAX_PASSWORD_FAILURES; i++) {
      const res = await recordPasswordFailure("locked@test.edu", t0);
      expect(res.locked).toBe(false);
    }
    const fifth = await recordPasswordFailure("locked@test.edu", t0);
    expect(fifth.locked).toBe(true);

    await expect(
      assertAccountNotLocked("locked@test.edu", new Date(t0.getTime() + 60_000))
    ).rejects.toBeInstanceOf(TooManyRequestsError);

    // Unlocked after 15 minutes
    await expect(
      assertAccountNotLocked("locked@test.edu", new Date(t0.getTime() + ACCOUNT_LOCKOUT_MS + 1))
    ).resolves.toBeUndefined();

    await clearPasswordFailures("locked@test.edu");
    await expect(assertAccountNotLocked("locked@test.edu", t0)).resolves.toBeUndefined();

    // IP rate limit persisted in PostgreSQL
    await enforceIpRateLimit("203.0.113.10", "login", 2, 60_000, t0);
    await enforceIpRateLimit("203.0.113.10", "login", 2, 60_000, t0);
    await expect(enforceIpRateLimit("203.0.113.10", "login", 2, 60_000, t0)).rejects.toBeInstanceOf(
      TooManyRequestsError
    );
  });

  it("notifies every active admin on registration and re-apply, and notifies student on approval/rejection", async () => {
    const { admin1, admin2 } = await seedAdminAndPlans();

    const reg = await registerStudent(
      {
        name: "Kavya Rao",
        usn: "1MS23CS310",
        roomNumber: "B-204",
        phone: "9876543210",
        email: "kavya@test.edu",
        password: "StudentPass123!",
        turnstileToken: "XXXX.DUMMY.TOKEN.XXXX",
        photoBuffer: Buffer.from("fake-photo-bytes"),
        ipAddress: "127.0.0.1",
      },
      { turnstile: { verify: vi.fn(async () => true) } }
    );

    const admin1Notifs = await prisma.notification.findMany({
      where: { userId: admin1.id, type: "NEW_REGISTRATION" },
    });
    const admin2Notifs = await prisma.notification.findMany({
      where: { userId: admin2.id, type: "NEW_REGISTRATION" },
    });
    expect(admin1Notifs).toHaveLength(1);
    expect(admin2Notifs).toHaveLength(1);
    expect(admin1Notifs[0]!.title).toBe("New registration request");
    expect(admin1Notifs[0]!.body).toContain("Kavya Rao");
    expect(admin1Notifs[0]!.body).toContain("1MS23CS310");

    // Reject creates student notification, then re-apply creates new admin notifications
    await rejectPendingStudent({
      profileId: reg.profileId,
      adminUserId: admin1.id,
      reason: "Unclear photo",
      releaseUsn: false,
      ipAddress: "127.0.0.1",
    });

    const studentRejectionNotifs = await prisma.notification.findMany({
      where: { userId: reg.userId, type: "REJECTION" },
    });
    expect(studentRejectionNotifs).toHaveLength(1);
    expect(studentRejectionNotifs[0]!.body).toContain("Unclear photo");

    await reapplyRejectedStudent({
      userId: reg.userId,
      name: "Kavya Rao",
      roomNumber: "B-205",
      ipAddress: "127.0.0.1",
    });

    const afterReapplyAdmin1 = await prisma.notification.findMany({
      where: { userId: admin1.id, type: "NEW_REGISTRATION" },
    });
    expect(afterReapplyAdmin1).toHaveLength(2);

    // Approve flips status, creates subscription + MESS ID, and notifies student
    const approved = await approvePendingStudent({
      profileId: reg.profileId,
      adminUserId: admin2.id,
      planType: PlanType.MONTHLY,
      amountPaidPaise: 300000,
      paymentMode: PaymentMode.UPI,
      startDate: "2026-12-06",
      ipAddress: "127.0.0.1",
    });
    expect(approved.messId).toBe("MESS-0001");

    const studentApprovalNotifs = await prisma.notification.findMany({
      where: { userId: reg.userId, type: "APPROVAL" },
    });
    expect(studentApprovalNotifs).toHaveLength(1);
    expect(studentApprovalNotifs[0]!.body).toContain("MESS-0001");
  });

  it("isolates /api/student/status and /api/admin/notifications with no-store headers and strict role checks", async () => {
    const { admin1 } = await seedAdminAndPlans();
    const { user: student1 } = await createPendingStudent("s1@test.edu", "1MS23CS401");
    await createPendingStudent("s2@test.edu", "1MS23CS402");

    // Anonymous callers are rejected (401)
    mockedSessionCookie = undefined;
    expect((await getStudentStatus()).status).toBe(401);
    expect((await getAdminNotifications()).status).toBe(401);

    // Student caller sees ONLY own status and is rejected from admin notifications (403)
    mockedSessionCookie = createSessionToken({
      userId: student1.id,
      role: Role.STUDENT,
      sessionVersion: 1,
    }).token;
    const statusRes = await getStudentStatus();
    expect(statusRes.status).toBe(200);
    expect(statusRes.headers.get("Cache-Control")).toContain("no-store");
    const statusJson = (await statusRes.json()) as { email: string; approvalStatus: string };
    expect(statusJson.email).toBe("s1@test.edu");
    expect(statusJson.approvalStatus).toBe("PENDING");
    expect((await getAdminNotifications()).status).toBe(403);

    // Admin caller sees admin notifications + live DB pending count (2)
    mockedSessionCookie = createSessionToken({
      userId: admin1.id,
      role: Role.ADMIN,
      sessionVersion: 1,
    }).token;
    const adminNotifRes = await getAdminNotifications();
    expect(adminNotifRes.status).toBe(200);
    expect(adminNotifRes.headers.get("Cache-Control")).toContain("no-store");
    const adminJson = (await adminNotifRes.json()) as { pendingApprovalsCount: number };
    expect(adminJson.pendingApprovalsCount).toBe(2);
  });
});
