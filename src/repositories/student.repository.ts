import { ApprovalStatus, PaymentMode, PlanType, Prisma, SubscriptionStatus } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";

export const studentRepository = {
  async findByProfileId(profileId: string) {
    return prisma.studentProfile.findUnique({
      where: { id: profileId },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            isActive: true,
            emailVerifiedAt: true,
            createdAt: true,
          },
        },
        subscriptions: {
          orderBy: { createdAt: "desc" },
        },
      },
    });
  },

  async findByUserId(userId: string) {
    return prisma.studentProfile.findUnique({
      where: { userId },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            isActive: true,
            emailVerifiedAt: true,
          },
        },
        subscriptions: {
          orderBy: { createdAt: "desc" },
        },
      },
    });
  },

  async listStudents(filters: { status?: ApprovalStatus; search?: string }) {
    const search = filters.search?.trim();
    return prisma.studentProfile.findMany({
      where: {
        ...(filters.status ? { approvalStatus: filters.status } : {}),
        ...(search
          ? {
              OR: [
                { usn: { contains: search, mode: "insensitive" } },
                { messId: { contains: search, mode: "insensitive" } },
                { user: { name: { contains: search, mode: "insensitive" } } },
                { user: { email: { contains: search, mode: "insensitive" } } },
              ],
            }
          : {}),
      },
      orderBy: [{ submittedAt: filters.status === ApprovalStatus.PENDING ? "desc" : "asc" }],
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            emailVerifiedAt: true,
            isActive: true,
          },
        },
        subscriptions: {
          where: { status: SubscriptionStatus.ACTIVE },
          orderBy: { endDate: "desc" },
          take: 1,
        },
      },
    });
  },

  async nextMessId(tx: Prisma.TransactionClient): Promise<string> {
    const rows = await tx.$queryRaw<Array<{ nextval: bigint }>>`SELECT nextval('mess_id_seq')`;
    const seq = Number(rows[0]?.nextval ?? 1);
    return `MESS-${String(seq).padStart(4, "0")}`;
  },

  async claimPendingForApproval(
    profileId: string,
    data: {
      messId: string;
      reviewedById: string;
      reviewedAt: Date;
    },
    tx: Prisma.TransactionClient
  ): Promise<number> {
    const result = await tx.studentProfile.updateMany({
      where: {
        id: profileId,
        approvalStatus: ApprovalStatus.PENDING,
      },
      data: {
        approvalStatus: ApprovalStatus.APPROVED,
        messId: data.messId,
        rejectionReason: null,
        suspensionReason: null,
        reviewedById: data.reviewedById,
        reviewedAt: data.reviewedAt,
      },
    });
    return result.count;
  },

  async createSubscription(
    data: {
      studentId: string;
      planId: string;
      planType: PlanType;
      amountPaidPaise: number;
      paymentMode: PaymentMode;
      referenceNote: string | null;
      startDate: string;
      endDate: string;
      graceDays: number;
      approvedById: string;
      approvedAt?: Date;
    },
    tx: Prisma.TransactionClient
  ) {
    return tx.subscription.create({
      data,
    });
  },
};
