import { ApprovalStatus, PaymentMode, PlanType } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { hashPassword } from "@/lib/security/crypto";

let mockProfileState: {
  id: string;
  userId: string;
  usn: string | null;
  releasedUsn: string | null;
  messId: string | null;
  approvalStatus: ApprovalStatus;
};
let mockNextMessSeq = 42;
const mockSubscriptions = new Map<string, Record<string, unknown>>();
const mockAuditEntries: Array<Record<string, unknown>> = [];

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    $transaction: vi.fn(async (cb: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        studentProfile: {
          findUnique: vi.fn(async ({ where }: { where: { id?: string; usn?: string } }) => {
            if (where.id && where.id === mockProfileState.id)
              return { ...mockProfileState, user: {} };
            if (where.usn && where.usn === mockProfileState.usn) return mockProfileState;
            return null;
          }),
          updateMany: vi.fn(
            async ({
              where,
              data,
            }: {
              where: { id: string; approvalStatus: ApprovalStatus };
              data: Record<string, unknown>;
            }) => {
              if (
                where.id === mockProfileState.id &&
                mockProfileState.approvalStatus === where.approvalStatus
              ) {
                Object.assign(mockProfileState, data);
                return { count: 1 };
              }
              return { count: 0 };
            }
          ),
          update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
            Object.assign(mockProfileState, data);
            return mockProfileState;
          }),
        },
        subscription: {
          findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
            const sub = mockSubscriptions.get(where.id);
            return sub ? { ...sub, student: { userId: mockProfileState.userId } } : null;
          }),
          update: vi.fn(
            async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
              const sub = mockSubscriptions.get(where.id)!;
              Object.assign(sub, data);
              return sub;
            }
          ),
        },
        notification: {
          create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
            id: "notif_1",
            ...data,
          })),
        },
        user: {
          findMany: vi.fn(async () => []),
        },
        realtimeEvent: {
          create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
            seq: Math.floor(Math.random() * 10000) + 1,
            createdAt: new Date(),
            ...data,
          })),
        },
      };
      return cb(tx);
    }),
  },
}));

vi.mock("@/repositories/plan.repository", () => ({
  planRepository: {
    findByType: vi.fn(async (type: PlanType) => ({
      id: `plan_${type}`,
      type,
      name: type,
      durationDays: type === PlanType.MONTHLY ? 30 : 150,
      feePaise: 300000,
      graceDays: 5,
      isActive: true,
    })),
  },
}));

vi.mock("@/repositories/student.repository", () => ({
  studentRepository: {
    nextMessId: vi.fn(async () => `MESS-${String(mockNextMessSeq++).padStart(4, "0")}`),
    claimPendingForApproval: vi.fn(
      async (id: string, data: { messId: string; reviewedById: string; reviewedAt: Date }) => {
        if (
          id === mockProfileState.id &&
          mockProfileState.approvalStatus === ApprovalStatus.PENDING
        ) {
          mockProfileState.approvalStatus = ApprovalStatus.APPROVED;
          mockProfileState.messId = data.messId;
          return 1;
        }
        return 0;
      }
    ),
    createSubscription: vi.fn(async (data: Record<string, unknown>) => {
      const sub = { id: `sub_${mockSubscriptions.size + 1}`, status: "ACTIVE", ...data };
      mockSubscriptions.set(sub.id, sub);
      return sub;
    }),
  },
}));

vi.mock("@/repositories/audit-log.repository", () => ({
  auditLogRepository: {
    insert: vi.fn(async (entry: Record<string, unknown>) => {
      mockAuditEntries.push(entry);
      return entry;
    }),
  },
}));

let adminPwHash = "";
vi.mock("@/repositories/user.repository", () => ({
  userRepository: {
    findById: vi.fn(async () => ({
      id: "admin_1",
      passwordHash: adminPwHash,
      role: "ADMIN",
      isActive: true,
    })),
  },
}));

import {
  approvePendingStudent,
  calculatePlanEndDate,
  isPendingOver24Hours,
  rejectPendingStudent,
  reverseStudentRejection,
  voidApprovalSubscription,
} from "../approval.service";

describe("approval.service", () => {
  beforeEach(async () => {
    adminPwHash = await hashPassword("AdminPass123!");
    mockNextMessSeq = 42;
    mockSubscriptions.clear();
    mockAuditEntries.length = 0;
    mockProfileState = {
      id: "prof_1",
      userId: "user_1",
      usn: "1MS23CS001",
      releasedUsn: null,
      messId: null,
      approvalStatus: ApprovalStatus.PENDING,
    };
  });

  it("calculates monthly 30-day end date in IST and detects >24h pending queue items", () => {
    expect(calculatePlanEndDate("2026-12-01", PlanType.MONTHLY, 99)).toBe("2026-12-30");
    expect(calculatePlanEndDate("2026-12-01", PlanType.SEMESTER, 150)).toBe("2027-04-29");

    const now = new Date("2026-12-04T12:00:00.000Z");
    expect(isPendingOver24Hours(new Date("2026-12-03T11:59:59.000Z"), now)).toBe(true);
    expect(isPendingOver24Hours(new Date("2026-12-03T12:01:00.000Z"), now)).toBe(false);
  });

  it("enforces double-approve concurrency: first admin wins, second gets ConflictError", async () => {
    const first = await approvePendingStudent({
      profileId: "prof_1",
      adminUserId: "admin_1",
      planType: PlanType.MONTHLY,
      amountPaidPaise: 300000,
      paymentMode: PaymentMode.UPI,
      startDate: "2026-12-01",
      ipAddress: "127.0.0.1",
    });

    expect(first.messId).toBe("MESS-0042");
    expect(first.subscription.endDate).toBe("2026-12-30");

    // Second admin acts on the same student -> 409 Conflict
    await expect(
      approvePendingStudent({
        profileId: "prof_1",
        adminUserId: "admin_2",
        planType: PlanType.MONTHLY,
        amountPaidPaise: 300000,
        paymentMode: PaymentMode.CASH,
        startDate: "2026-12-01",
        ipAddress: "127.0.0.1",
      })
    ).rejects.toThrow(/already processed/i);
  });

  it("supports reject-and-release-USN and reversing rejection", async () => {
    const rej = await rejectPendingStudent({
      profileId: "prof_1",
      adminUserId: "admin_1",
      reason: "Invalid payment reference",
      releaseUsn: true,
      ipAddress: "127.0.0.1",
    });

    expect(rej.releasedUsn).toBe(true);
    expect(mockProfileState.usn).toBeNull();
    expect(mockProfileState.releasedUsn).toBe("1MS23CS001");

    await reverseStudentRejection({
      profileId: "prof_1",
      adminUserId: "admin_1",
      ipAddress: "127.0.0.1",
    });

    expect(mockProfileState.approvalStatus).toBe(ApprovalStatus.PENDING);
    expect(mockProfileState.usn).toBe("1MS23CS001");
  });

  it("never reuses MESS ID after voiding an approval and re-approving", async () => {
    const approved = await approvePendingStudent({
      profileId: "prof_1",
      adminUserId: "admin_1",
      planType: PlanType.MONTHLY,
      amountPaidPaise: 300000,
      paymentMode: PaymentMode.CASH,
      startDate: "2026-12-01",
      ipAddress: "127.0.0.1",
    });
    expect(approved.messId).toBe("MESS-0042");

    await voidApprovalSubscription({
      profileId: "prof_1",
      subscriptionId: approved.subscription.id,
      adminUserId: "admin_1",
      adminPassword: "AdminPass123!",
      reason: "Wrong student approved",
      newStatus: ApprovalStatus.PENDING,
      ipAddress: "127.0.0.1",
    });

    const reApproved = await approvePendingStudent({
      profileId: "prof_1",
      adminUserId: "admin_1",
      planType: PlanType.MONTHLY,
      amountPaidPaise: 300000,
      paymentMode: PaymentMode.UPI,
      startDate: "2026-12-02",
      ipAddress: "127.0.0.1",
    });
    expect(reApproved.messId).toBe("MESS-0042");
    expect(mockNextMessSeq).toBe(43); // sequence was NOT incremented again or reused for someone else
  });
});
