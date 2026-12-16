import { ApprovalStatus, OtpPurpose, Role } from "@prisma/client";
import {
  createLoginChallengeToken,
  createRegistrationCorrectionToken,
  createSessionToken,
  TRUSTED_DEVICE_TTL_SECONDS,
  verifyLoginChallengeToken,
  verifyRegistrationCorrectionToken,
} from "@/lib/auth/session";
import { BadRequestError, ConflictError, ForbiddenError, UnauthorizedError } from "@/lib/errors";
import {
  encryptPhone,
  generateOpaqueToken,
  hashPassword,
  sha256Hex,
  verifyPassword,
} from "@/lib/security/crypto";
import {
  assertAccountNotLocked,
  clearPasswordFailures,
  enforceIpRateLimit,
  recordPasswordFailure,
} from "@/lib/security/rate-limit";
import {
  assertTurnstileValid,
  type TurnstileVerifier,
  turnstileVerifier,
} from "@/lib/security/turnstile";
import { processStudentPhoto, storeStudentPhotos } from "@/lib/storage/photo";
import { type Clock, resolveNow } from "@/lib/time/clock";
import { auditLogRepository } from "@/repositories/audit-log.repository";
import { userRepository } from "@/repositories/user.repository";
import { adminChannel, studentChannel } from "@/lib/realtime/types";
import { commitAndEmitRealtimeEvents } from "@/services/realtime.service";
import { notifyActiveAdminsOfRegistration } from "@/services/notification.service";
import { issueOtp, verifyOtp } from "@/services/otp.service";

export interface RegisterStudentInput {
  name: string;
  usn: string;
  roomNumber: string;
  phone: string;
  email: string;
  password: string;
  turnstileToken: string;
  photoBuffer: Buffer | null;
  correctionToken?: string;
  ipAddress: string;
  now?: Date;
  clock?: Clock;
}

export async function registerStudent(
  input: RegisterStudentInput,
  deps: { turnstile?: TurnstileVerifier } = {}
) {
  const now = resolveNow(input.clock, input.now);
  await enforceIpRateLimit(input.ipAddress, "register", 10, 15 * 60 * 1000, now);
  await assertTurnstileValid(
    input.turnstileToken,
    input.ipAddress,
    deps.turnstile ?? turnstileVerifier
  );

  const normalizedEmail = input.email.trim().toLowerCase();
  const normalizedUsn = input.usn.trim().toUpperCase();

  const correction = input.correctionToken
    ? verifyRegistrationCorrectionToken(input.correctionToken)
    : null;

  if (correction) {
    const existingDraft = await userRepository.findById(correction.userId);
    if (
      existingDraft &&
      existingDraft.role === Role.STUDENT &&
      !existingDraft.emailVerifiedAt &&
      existingDraft.studentProfile?.id === correction.profileId &&
      existingDraft.studentProfile.approvalStatus === ApprovalStatus.PENDING
    ) {
      const existingUsn = await userRepository.findStudentProfileByUsn(normalizedUsn);
      if (existingUsn && existingUsn.id !== correction.profileId) {
        throw new ConflictError("This USN is already associated with an account.", "USN_EXISTS");
      }

      const existingEmailUser = await userRepository.findByEmail(normalizedEmail);
      if (existingEmailUser && existingEmailUser.id !== correction.userId) {
        throw new BadRequestError(
          "Unable to complete registration with these details. Please verify your inputs or sign in.",
          "REGISTRATION_UNAVAILABLE"
        );
      }

      let photoPaths: { thumbPath?: string; fullPath?: string } = {};
      if (input.photoBuffer) {
        const processed = await processStudentPhoto(input.photoBuffer);
        photoPaths = await storeStudentPhotos(processed);
      }

      const passwordHash = await hashPassword(input.password);
      const phoneEncrypted = encryptPhone(input.phone);

      const { user, profile } = await userRepository.updateUnverifiedStudentDraft({
        userId: correction.userId,
        profileId: correction.profileId,
        email: normalizedEmail,
        name: input.name.trim(),
        passwordHash,
        usn: normalizedUsn,
        roomNumber: input.roomNumber.trim(),
        phoneEncrypted,
        photoThumbPath: photoPaths.thumbPath,
        photoFullPath: photoPaths.fullPath,
      });

      const otpRes = await issueOtp({
        email: normalizedEmail,
        purpose: OtpPurpose.REGISTRATION,
        recipientName: user.name,
        now,
      });

      await commitAndEmitRealtimeEvents([
        {
          channel: adminChannel(),
          eventType: "student.registered",
          entityType: "StudentProfile",
          entityId: profile.id,
          payload: {
            profileId: profile.id,
            name: user.name,
            usn: profile.usn ?? normalizedUsn,
            roomNumber: profile.roomNumber,
            isCorrection: true,
          },
          createdAt: now,
        },
      ]);

      const nextCorrectionToken = createRegistrationCorrectionToken({
        userId: user.id,
        profileId: profile.id,
      });

      return {
        userId: user.id,
        profileId: profile.id,
        email: user.email,
        correctionToken: nextCorrectionToken,
        ...(otpRes.demoOtpCode ? { demoOtpCode: otpRes.demoOtpCode } : {}),
        message: otpRes.demoOtpCode
          ? `Registration submitted. Demo Mode (Gmail SMTP not configured): your OTP is ${otpRes.demoOtpCode}.`
          : "Registration submitted. Enter the 6-digit OTP sent to your email.",
      };
    }
  }

  if (!input.photoBuffer) {
    throw new BadRequestError("Student photo upload is required.", "PHOTO_REQUIRED");
  }

  const existingUsn = await userRepository.findStudentProfileByUsn(normalizedUsn);
  if (existingUsn) {
    throw new ConflictError("This USN is already associated with an account.", "USN_EXISTS");
  }

  const existingUser = await userRepository.findByEmail(normalizedEmail);
  if (existingUser) {
    // Generic message so registered emails cannot be enumerated
    throw new BadRequestError(
      "Unable to complete registration with these details. Please verify your inputs or sign in.",
      "REGISTRATION_UNAVAILABLE"
    );
  }

  const processedPhotos = await processStudentPhoto(input.photoBuffer);
  const { thumbPath, fullPath } = await storeStudentPhotos(processedPhotos);

  const passwordHash = await hashPassword(input.password);
  const phoneEncrypted = encryptPhone(input.phone);

  const { user, profile } = await userRepository.createStudentWithProfile({
    email: normalizedEmail,
    name: input.name.trim(),
    passwordHash,
    usn: normalizedUsn,
    roomNumber: input.roomNumber.trim(),
    phoneEncrypted,
    photoThumbPath: thumbPath,
    photoFullPath: fullPath,
    consentAcceptedAt: now,
    submittedAt: now,
  });

  await auditLogRepository.insert({
    actorId: user.id,
    actorRole: Role.STUDENT,
    action: "STUDENT_REGISTERED",
    targetType: "StudentProfile",
    targetId: profile.id,
    afterJson: {
      usn: profile.usn,
      roomNumber: profile.roomNumber,
      approvalStatus: profile.approvalStatus,
    },
    ipAddress: input.ipAddress,
    createdAt: now,
  });

  const otpRes = await issueOtp({
    email: normalizedEmail,
    purpose: OtpPurpose.REGISTRATION,
    recipientName: user.name,
    now,
  });

  await notifyActiveAdminsOfRegistration({
    studentProfileId: profile.id,
    studentName: user.name,
    studentUsn: profile.usn ?? normalizedUsn,
    isReapply: false,
  });

  await commitAndEmitRealtimeEvents([
    {
      channel: adminChannel(),
      eventType: "student.registered",
      entityType: "StudentProfile",
      entityId: profile.id,
      payload: {
        profileId: profile.id,
        name: user.name,
        usn: profile.usn ?? normalizedUsn,
        roomNumber: profile.roomNumber,
        submittedAt: now.toISOString(),
      },
      createdAt: now,
    },
  ]);

  const correctionToken = createRegistrationCorrectionToken({
    userId: user.id,
    profileId: profile.id,
  });

  return {
    userId: user.id,
    profileId: profile.id,
    email: user.email,
    correctionToken,
    ...(otpRes.demoOtpCode ? { demoOtpCode: otpRes.demoOtpCode } : {}),
    message: otpRes.demoOtpCode
      ? `Registration submitted. Demo Mode (Gmail SMTP not configured): your OTP is ${otpRes.demoOtpCode}.`
      : "Registration submitted. Enter the 6-digit OTP sent to your email.",
  };
}

export async function verifyRegistrationOtp(input: {
  email: string;
  code: string;
  ipAddress: string;
  now?: Date;
  clock?: Clock;
}) {
  const now = resolveNow(input.clock, input.now);
  await enforceIpRateLimit(input.ipAddress, "otp_verify", 20, 15 * 60 * 1000, now);
  const normalizedEmail = input.email.trim().toLowerCase();

  const user = await userRepository.findByEmail(normalizedEmail);
  if (!user) {
    throw new BadRequestError("Invalid or expired OTP code.", "OTP_INVALID");
  }

  await verifyOtp({
    email: normalizedEmail,
    purpose: OtpPurpose.REGISTRATION,
    code: input.code,
    now,
  });

  await userRepository.markEmailVerified(user.id, now);

  await auditLogRepository.insert({
    actorId: user.id,
    actorRole: user.role,
    action: "REGISTRATION_EMAIL_VERIFIED",
    targetType: "User",
    targetId: user.id,
    ipAddress: input.ipAddress,
    createdAt: now,
  });

  await commitAndEmitRealtimeEvents([
    {
      channel: adminChannel(),
      eventType: "student.email_verified",
      entityType: "User",
      entityId: user.id,
      payload: {
        profileId: user.studentProfile?.id ?? null,
        name: user.name,
      },
      createdAt: now,
    },
    {
      channel: studentChannel(user.id),
      eventType: "student.email_verified",
      entityType: "User",
      entityId: user.id,
      payload: { emailVerified: true },
      createdAt: now,
    },
  ]);

  const session = createSessionToken({
    userId: user.id,
    role: user.role,
    sessionVersion: user.sessionVersion,
    now,
  });

  return {
    session,
    role: user.role,
    approvalStatus: user.studentProfile?.approvalStatus ?? null,
  };
}

export async function loginWithPassword(input: {
  email: string;
  password: string;
  trustedDeviceCookie: string | null;
  ipAddress: string;
  portal?: "ADMIN" | "STUDENT";
  now?: Date;
}) {
  const now = input.now ?? new Date();
  await enforceIpRateLimit(input.ipAddress, "login", 25, 15 * 60 * 1000, now);

  const normalizedEmail = input.email.trim().toLowerCase();
  await assertAccountNotLocked(normalizedEmail, now);

  const user = await userRepository.findByEmail(normalizedEmail);
  if (!user || !user.isActive) {
    await recordPasswordFailure(normalizedEmail, now);
    throw new UnauthorizedError("Invalid email or password.", "INVALID_CREDENTIALS");
  }

  const passwordOk = await verifyPassword(input.password, user.passwordHash);
  if (!passwordOk) {
    const result = await recordPasswordFailure(normalizedEmail, now);
    if (result.locked) {
      throw new UnauthorizedError(
        "Invalid email or password. Account locked for 15 minutes after repeated failures.",
        "ACCOUNT_LOCKED"
      );
    }
    throw new UnauthorizedError("Invalid email or password.", "INVALID_CREDENTIALS");
  }

  await clearPasswordFailures(normalizedEmail);

  if (input.portal === "ADMIN" && user.role !== Role.ADMIN) {
    throw new ForbiddenError("This portal is for administrators only.", "ADMIN_PORTAL_ONLY");
  }

  // Admins ALWAYS require OTP on every login (no trusted-device bypass)
  if (user.role === Role.STUDENT && user.emailVerifiedAt && input.trustedDeviceCookie) {
    const tokenHash = sha256Hex(input.trustedDeviceCookie);
    const trustedDevice = await userRepository.findValidTrustedDevice(user.id, tokenHash, now);
    if (trustedDevice) {
      await userRepository.touchTrustedDevice(trustedDevice.id, now);
      await userRepository.updateLastLogin(user.id, now);
      const session = createSessionToken({
        userId: user.id,
        role: user.role,
        sessionVersion: user.sessionVersion,
        now,
      });
      return {
        requiresOtp: false as const,
        session,
        role: user.role,
        approvalStatus: user.studentProfile?.approvalStatus ?? null,
      };
    }
  }

  const otpPurpose = user.emailVerifiedAt ? OtpPurpose.LOGIN : OtpPurpose.REGISTRATION;
  const otpRes = await issueOtp({
    email: user.email,
    purpose: otpPurpose,
    recipientName: user.name,
    now,
  });

  const challengeToken = createLoginChallengeToken({
    userId: user.id,
    email: user.email,
    role: user.role,
    portal: input.portal,
    now,
  });

  return {
    requiresOtp: true as const,
    challengeToken,
    role: user.role,
    ...(otpRes.demoOtpCode ? { demoOtpCode: otpRes.demoOtpCode } : {}),
    message: otpRes.demoOtpCode
      ? `Demo Mode (Gmail SMTP not configured): your login OTP is ${otpRes.demoOtpCode}.`
      : "Enter the 6-digit OTP sent to your email to complete login.",
  };
}

export async function verifyLoginOtp(input: {
  challengeToken: string;
  code: string;
  rememberDevice: boolean;
  userAgent: string | null;
  ipAddress: string;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  await enforceIpRateLimit(input.ipAddress, "login_otp", 20, 15 * 60 * 1000, now);

  const challenge = verifyLoginChallengeToken(input.challengeToken, now);
  if (!challenge) {
    throw new UnauthorizedError(
      "Login session expired. Please sign in again.",
      "CHALLENGE_EXPIRED"
    );
  }

  const user = await userRepository.findById(challenge.userId);
  if (!user || !user.isActive || user.role !== challenge.role) {
    throw new UnauthorizedError("Login session expired. Please sign in again.", "INVALID_SESSION");
  }
  if (challenge.portal === "ADMIN" && user.role !== Role.ADMIN) {
    throw new ForbiddenError("This portal is for administrators only.", "ADMIN_PORTAL_ONLY");
  }

  const purpose = user.emailVerifiedAt ? OtpPurpose.LOGIN : OtpPurpose.REGISTRATION;
  await verifyOtp({
    email: user.email,
    purpose,
    code: input.code,
    now,
  });

  if (!user.emailVerifiedAt) {
    await userRepository.markEmailVerified(user.id, now);
  }
  await userRepository.updateLastLogin(user.id, now);

  let newTrustedDeviceToken: string | null = null;
  if (user.role === Role.STUDENT && input.rememberDevice) {
    newTrustedDeviceToken = generateOpaqueToken(32);
    await userRepository.createTrustedDevice({
      userId: user.id,
      tokenHash: sha256Hex(newTrustedDeviceToken),
      userAgent: input.userAgent?.slice(0, 200) ?? null,
      expiresAt: new Date(now.getTime() + TRUSTED_DEVICE_TTL_SECONDS * 1000),
    });
  }

  if (user.role === Role.ADMIN) {
    await auditLogRepository.insert({
      actorId: user.id,
      actorRole: Role.ADMIN,
      action: "ADMIN_LOGIN",
      targetType: "User",
      targetId: user.id,
      ipAddress: input.ipAddress,
    });
  }

  const session = createSessionToken({
    userId: user.id,
    role: user.role,
    sessionVersion: user.sessionVersion,
    now,
  });

  return {
    session,
    role: user.role,
    approvalStatus: user.studentProfile?.approvalStatus ?? null,
    newTrustedDeviceToken,
  };
}

export async function resendOtpChallenge(input: {
  email: string;
  purpose: "REGISTRATION" | "PASSWORD_RESET" | "LOGIN";
  challengeToken?: string;
  ipAddress: string;
}) {
  await enforceIpRateLimit(input.ipAddress, "otp_resend", 15, 15 * 60 * 1000);

  if (input.purpose === "LOGIN") {
    if (!input.challengeToken) {
      throw new BadRequestError("Login challenge token is required.", "MISSING_CHALLENGE");
    }
    const challenge = verifyLoginChallengeToken(input.challengeToken);
    if (!challenge) {
      throw new UnauthorizedError(
        "Login session expired. Please sign in again.",
        "CHALLENGE_EXPIRED"
      );
    }
    const user = await userRepository.findById(challenge.userId);
    let demoOtpCode: string | undefined;
    if (user && user.isActive) {
      const otpRes = await issueOtp({
        email: user.email,
        purpose: user.emailVerifiedAt ? OtpPurpose.LOGIN : OtpPurpose.REGISTRATION,
        recipientName: user.name,
      });
      demoOtpCode = otpRes.demoOtpCode;
    }
    return {
      ...(demoOtpCode ? { demoOtpCode } : {}),
      message: demoOtpCode
        ? `Demo Mode (Gmail SMTP not configured): your new OTP is ${demoOtpCode}.`
        : "If eligible, a new verification code has been sent.",
    };
  }

  const normalizedEmail = input.email.trim().toLowerCase();
  const user = await userRepository.findByEmail(normalizedEmail);
  let demoOtpCode: string | undefined;
  if (user && user.isActive) {
    const purpose =
      input.purpose === "REGISTRATION" ? OtpPurpose.REGISTRATION : OtpPurpose.PASSWORD_RESET;
    const otpRes = await issueOtp({
      email: user.email,
      purpose,
      recipientName: user.name,
    });
    demoOtpCode = otpRes.demoOtpCode;
  }

  return {
    ...(demoOtpCode ? { demoOtpCode } : {}),
    message: demoOtpCode
      ? `Demo Mode (Gmail SMTP not configured): your new OTP is ${demoOtpCode}.`
      : "If an account exists for that email, a new verification code has been sent.",
  };
}

export async function requestPasswordReset(
  input: { email: string; turnstileToken: string; ipAddress: string },
  deps: { turnstile?: TurnstileVerifier } = {}
) {
  await enforceIpRateLimit(input.ipAddress, "pwd_reset_req", 10, 15 * 60 * 1000);
  await assertTurnstileValid(
    input.turnstileToken,
    input.ipAddress,
    deps.turnstile ?? turnstileVerifier
  );

  const normalizedEmail = input.email.trim().toLowerCase();
  const user = await userRepository.findByEmail(normalizedEmail);
  let demoOtpCode: string | undefined;
  if (user && user.isActive) {
    const otpRes = await issueOtp({
      email: user.email,
      purpose: OtpPurpose.PASSWORD_RESET,
      recipientName: user.name,
    });
    demoOtpCode = otpRes.demoOtpCode;
  }

  return {
    ...(demoOtpCode ? { demoOtpCode } : {}),
    message: demoOtpCode
      ? `Demo Mode (Gmail SMTP not configured): your reset OTP is ${demoOtpCode}.`
      : "If an account exists for that email, a 6-digit password reset code has been sent.",
  };
}

export async function confirmPasswordReset(input: {
  email: string;
  code: string;
  newPassword: string;
  ipAddress: string;
}) {
  await enforceIpRateLimit(input.ipAddress, "pwd_reset_confirm", 15, 15 * 60 * 1000);
  const normalizedEmail = input.email.trim().toLowerCase();

  const user = await userRepository.findByEmail(normalizedEmail);
  if (!user || !user.isActive) {
    throw new BadRequestError("Invalid or expired password reset code.", "OTP_INVALID");
  }

  await verifyOtp({
    email: normalizedEmail,
    purpose: OtpPurpose.PASSWORD_RESET,
    code: input.code,
  });

  const passwordHash = await hashPassword(input.newPassword);
  await userRepository.updatePasswordAndBumpSession(user.id, passwordHash);
  await clearPasswordFailures(normalizedEmail);

  await auditLogRepository.insert({
    actorId: user.id,
    actorRole: user.role,
    action: "PASSWORD_RESET",
    targetType: "User",
    targetId: user.id,
    ipAddress: input.ipAddress,
  });

  return { message: "Password updated successfully. Please log in with your new password." };
}
