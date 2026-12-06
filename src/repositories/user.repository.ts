import { Prisma, Role } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";

export const userRepository = {
  async findByEmail(email: string) {
    return prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
      include: { studentProfile: true },
    });
  },

  async findById(id: string) {
    return prisma.user.findUnique({
      where: { id },
      include: { studentProfile: true },
    });
  },

  async findStudentProfileByUsn(usn: string) {
    return prisma.studentProfile.findUnique({
      where: { usn: usn.trim().toUpperCase() },
    });
  },

  async createStudentWithProfile(data: {
    email: string;
    name: string;
    passwordHash: string;
    usn: string;
    roomNumber: string;
    phoneEncrypted: string;
    photoThumbPath: string;
    photoFullPath: string;
    consentAcceptedAt: Date;
    submittedAt?: Date;
  }) {
    return prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: data.email,
          name: data.name,
          passwordHash: data.passwordHash,
          role: Role.STUDENT,
          isActive: true,
          ...(data.submittedAt ? { createdAt: data.submittedAt } : {}),
        },
      });

      const profile = await tx.studentProfile.create({
        data: {
          userId: user.id,
          usn: data.usn,
          roomNumber: data.roomNumber,
          phoneEncrypted: data.phoneEncrypted,
          photoThumbPath: data.photoThumbPath,
          photoFullPath: data.photoFullPath,
          consentAcceptedAt: data.consentAcceptedAt,
          ...(data.submittedAt ? { submittedAt: data.submittedAt } : {}),
        },
      });

      return { user, profile };
    });
  },

  async updateUnverifiedStudentDraft(data: {
    userId: string;
    profileId: string;
    email: string;
    name: string;
    passwordHash: string;
    usn: string;
    roomNumber: string;
    phoneEncrypted: string;
    photoThumbPath?: string;
    photoFullPath?: string;
  }) {
    return prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: data.userId },
        data: {
          email: data.email,
          name: data.name,
          passwordHash: data.passwordHash,
        },
      });

      const profile = await tx.studentProfile.update({
        where: { id: data.profileId },
        data: {
          usn: data.usn,
          roomNumber: data.roomNumber,
          phoneEncrypted: data.phoneEncrypted,
          ...(data.photoThumbPath ? { photoThumbPath: data.photoThumbPath } : {}),
          ...(data.photoFullPath ? { photoFullPath: data.photoFullPath } : {}),
        },
      });

      return { user, profile };
    });
  },

  async markEmailVerified(userId: string, now: Date) {
    return prisma.user.update({
      where: { id: userId },
      data: { emailVerifiedAt: now },
    });
  },

  async updateLastLogin(userId: string, now: Date) {
    return prisma.user.update({
      where: { id: userId },
      data: { lastLoginAt: now },
    });
  },

  async updatePasswordAndBumpSession(userId: string, passwordHash: string) {
    return prisma.$transaction(async (tx) => {
      await tx.trustedDevice.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      return tx.user.update({
        where: { id: userId },
        data: {
          passwordHash,
          sessionVersion: { increment: 1 },
        },
      });
    });
  },

  async createTrustedDevice(data: {
    userId: string;
    tokenHash: string;
    userAgent: string | null;
    expiresAt: Date;
  }) {
    return prisma.trustedDevice.create({
      data,
    });
  },

  async findValidTrustedDevice(userId: string, tokenHash: string, now: Date) {
    return prisma.trustedDevice.findFirst({
      where: {
        userId,
        tokenHash,
        revokedAt: null,
        expiresAt: { gt: now },
      },
    });
  },

  async touchTrustedDevice(id: string, now: Date) {
    return prisma.trustedDevice.update({
      where: { id },
      data: { lastUsedAt: now },
    });
  },

  async listAdmins() {
    return prisma.user.findMany({
      where: { role: Role.ADMIN },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        isActive: true,
        lastLoginAt: true,
        createdAt: true,
      },
    });
  },

  async createAdmin(
    data: { email: string; name: string; passwordHash: string },
    tx: Prisma.TransactionClient = prisma
  ) {
    return tx.user.create({
      data: {
        email: data.email,
        name: data.name,
        passwordHash: data.passwordHash,
        role: Role.ADMIN,
        isActive: true,
        emailVerifiedAt: new Date(),
      },
    });
  },
};
