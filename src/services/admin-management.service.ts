import { OtpPurpose, Role } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { ConflictError, NotFoundError, UnauthorizedError } from "@/lib/errors";
import { hashPassword, verifyPassword } from "@/lib/security/crypto";
import { auditLogRepository } from "@/repositories/audit-log.repository";
import { userRepository } from "@/repositories/user.repository";
import { issueOtp, verifyOtp } from "@/services/otp.service";

export async function verifyAdminReentry(adminUserId: string, adminPassword: string) {
  const admin = await userRepository.findById(adminUserId);
  if (!admin || admin.role !== Role.ADMIN || !admin.isActive) {
    throw new UnauthorizedError("Admin session invalid.");
  }
  const ok = await verifyPassword(adminPassword, admin.passwordHash);
  if (!ok) {
    throw new UnauthorizedError("Admin password verification failed.", "REENTRY_FAILED");
  }
  return admin;
}

export async function listAdmins() {
  return userRepository.listAdmins();
}

export async function requestAddAdminOtp(adminUserId: string, adminPassword: string) {
  const admin = await verifyAdminReentry(adminUserId, adminPassword);
  const otpRes = await issueOtp({
    email: admin.email,
    purpose: OtpPurpose.ADD_ADMIN,
    recipientName: admin.name,
  });
  return {
    ...(otpRes.demoOtpCode ? { demoOtpCode: otpRes.demoOtpCode } : {}),
    message: otpRes.demoOtpCode
      ? `Demo Mode (Brevo API key not configured): your OTP is ${otpRes.demoOtpCode}.`
      : `Verification OTP sent to ${admin.email}`,
  };
}

export async function addAdminAccount(input: {
  actorAdminId: string;
  adminPassword: string;
  otpCode: string;
  newAdminName: string;
  newAdminEmail: string;
  newAdminPassword: string;
  ipAddress: string;
}) {
  const actor = await verifyAdminReentry(input.actorAdminId, input.adminPassword);

  await verifyOtp({
    email: actor.email,
    purpose: OtpPurpose.ADD_ADMIN,
    code: input.otpCode,
  });

  const normalizedEmail = input.newAdminEmail.trim().toLowerCase();
  const existing = await userRepository.findByEmail(normalizedEmail);
  if (existing) {
    throw new ConflictError("An account with this email already exists.");
  }

  const passwordHash = await hashPassword(input.newAdminPassword);

  return prisma.$transaction(async (tx) => {
    const created = await userRepository.createAdmin(
      {
        email: normalizedEmail,
        name: input.newAdminName.trim(),
        passwordHash,
      },
      tx
    );

    await auditLogRepository.insert(
      {
        actorId: actor.id,
        actorRole: Role.ADMIN,
        action: "ADMIN_ADDED",
        targetType: "User",
        targetId: created.id,
        afterJson: { email: created.email, name: created.name, role: created.role },
        ipAddress: input.ipAddress,
      },
      tx
    );

    return {
      id: created.id,
      email: created.email,
      name: created.name,
      role: created.role,
      isActive: created.isActive,
    };
  });
}

export async function setAdminActiveStatus(input: {
  actorAdminId: string;
  targetAdminId: string;
  adminPassword: string;
  isActive: boolean;
  ipAddress: string;
}) {
  await verifyAdminReentry(input.actorAdminId, input.adminPassword);

  return prisma.$transaction(async (tx) => {
    const target = await tx.user.findUnique({ where: { id: input.targetAdminId } });
    if (!target || target.role !== Role.ADMIN) {
      throw new NotFoundError("Admin user not found.");
    }

    if (!input.isActive && target.isActive) {
      const activeAdminCount = await tx.user.count({
        where: { role: Role.ADMIN, isActive: true },
      });
      if (activeAdminCount <= 1) {
        throw new ConflictError(
          "The last active admin can never be removed or deactivated.",
          "LAST_ADMIN_PROTECTED"
        );
      }
    }

    const updated = await tx.user.update({
      where: { id: target.id },
      data: {
        isActive: input.isActive,
        ...(!input.isActive ? { sessionVersion: { increment: 1 } } : {}),
      },
      select: {
        id: true,
        email: true,
        name: true,
        isActive: true,
      },
    });

    await auditLogRepository.insert(
      {
        actorId: input.actorAdminId,
        actorRole: Role.ADMIN,
        action: input.isActive ? "ADMIN_REACTIVATED" : "ADMIN_DEACTIVATED",
        targetType: "User",
        targetId: target.id,
        beforeJson: { isActive: target.isActive },
        afterJson: { isActive: updated.isActive },
        ipAddress: input.ipAddress,
      },
      tx
    );

    return updated;
  });
}

export async function adminUpdateStudentEmail(input: {
  actorAdminId: string;
  studentProfileId: string;
  newEmail: string;
  reason: string;
  isLostEmailRecovery: boolean;
  adminPassword: string;
  ipAddress: string;
}) {
  await verifyAdminReentry(input.actorAdminId, input.adminPassword);
  const normalizedEmail = input.newEmail.trim().toLowerCase();

  return prisma.$transaction(async (tx) => {
    const profile = await tx.studentProfile.findUnique({
      where: { id: input.studentProfileId },
      include: { user: true },
    });
    if (!profile) {
      throw new NotFoundError("Student profile not found.");
    }

    const conflict = await tx.user.findUnique({ where: { email: normalizedEmail } });
    if (conflict && conflict.id !== profile.userId) {
      throw new ConflictError("Another account is already using this email address.");
    }

    const oldEmail = profile.user.email;

    await tx.trustedDevice.updateMany({
      where: { userId: profile.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    const updatedUser = await tx.user.update({
      where: { id: profile.userId },
      data: {
        email: normalizedEmail,
        emailVerifiedAt: new Date(),
        sessionVersion: { increment: 1 },
      },
    });

    await auditLogRepository.insert(
      {
        actorId: input.actorAdminId,
        actorRole: Role.ADMIN,
        action: input.isLostEmailRecovery ? "STUDENT_LOST_EMAIL_RECOVERY" : "STUDENT_EMAIL_CHANGED",
        targetType: "User",
        targetId: profile.userId,
        beforeJson: { email: oldEmail },
        afterJson: {
          email: updatedUser.email,
          reason: input.reason.trim(),
          isLostEmailRecovery: input.isLostEmailRecovery,
        },
        ipAddress: input.ipAddress,
      },
      tx
    );

    return {
      userId: updatedUser.id,
      oldEmail,
      newEmail: updatedUser.email,
    };
  });
}

export async function listAuditLogs(limit = 100) {
  return auditLogRepository.listRecent(limit);
}
