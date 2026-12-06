import { OtpPurpose } from "@prisma/client";
import {
  buildOtpEmail,
  getAppEmailName,
  sendEmail,
  type EmailDriver,
  type SendEmailInput,
  type SendEmailResult,
} from "@/lib/email";
import { isDemoMode, isDemoOtpHelperEnabled } from "@/lib/env";
import { BadRequestError, NotFoundError, TooManyRequestsError } from "@/lib/errors";
import { generateNumericOtp, sha256Hex, timingSafeEqualStr } from "@/lib/security/crypto";
import { type Clock, resolveNow } from "@/lib/time/clock";
import { otpRepository } from "@/repositories/otp.repository";

export const OTP_EXPIRY_MS = 5 * 60 * 1000; // 5 minutes
export const OTP_MAX_ATTEMPTS = 3;
export const OTP_RESEND_COOLDOWN_MS = 60 * 1000; // 60 seconds
export const OTP_MAX_PER_HOUR = 5;

export interface OtpRepoLike {
  countIssuedSince: typeof otpRepository.countIssuedSince;
  findLatestByEmailAndPurpose: typeof otpRepository.findLatestByEmailAndPurpose;
  invalidateActiveOtps: typeof otpRepository.invalidateActiveOtps;
  createOtp: typeof otpRepository.createOtp;
  incrementAttempts: typeof otpRepository.incrementAttempts;
  markConsumed: typeof otpRepository.markConsumed;
}

export type OtpEmailSender = (input: SendEmailInput) => Promise<SendEmailResult>;

export function hashOtpCode(email: string, purpose: OtpPurpose, code: string): string {
  return sha256Hex(`${email.trim().toLowerCase()}:${purpose}:${code.trim()}`);
}

export async function issueOtp(
  input: {
    email: string;
    purpose: OtpPurpose;
    recipientName?: string;
    now?: Date;
    clock?: Clock;
  },
  deps: { otpRepo?: OtpRepoLike; sendEmail?: OtpEmailSender } = {}
): Promise<{
  expiresAt: Date;
  deliveryProvider: EmailDriver;
  devCode?: string;
  demoOtpCode?: string;
}> {
  const otpRepo = deps.otpRepo ?? otpRepository;
  const emailSender = deps.sendEmail ?? sendEmail;
  const now = resolveNow(input.clock, input.now);
  const normalizedEmail = input.email.trim().toLowerCase();

  const latest = await otpRepo.findLatestByEmailAndPurpose(normalizedEmail, input.purpose);
  if (latest && now.getTime() - latest.createdAt.getTime() < OTP_RESEND_COOLDOWN_MS) {
    const retryAfter = Math.max(
      1,
      Math.ceil((OTP_RESEND_COOLDOWN_MS - (now.getTime() - latest.createdAt.getTime())) / 1000)
    );
    throw new TooManyRequestsError(
      `Please wait ${retryAfter} seconds before requesting another OTP.`,
      retryAfter,
      "OTP_COOLDOWN"
    );
  }

  const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);
  const hourlyCount = await otpRepo.countIssuedSince(normalizedEmail, oneHourAgo);
  if (hourlyCount >= OTP_MAX_PER_HOUR) {
    throw new TooManyRequestsError(
      "Maximum of 5 OTP requests per hour reached for this email. Please try again later.",
      3600,
      "OTP_HOURLY_LIMIT"
    );
  }

  const code = generateNumericOtp();
  const codeHash = hashOtpCode(normalizedEmail, input.purpose, code);
  const expiresAt = new Date(now.getTime() + OTP_EXPIRY_MS);

  const template = buildOtpEmail({
    code,
    validMinutes: 5,
    appName: getAppEmailName(),
  });

  // Deliver email BEFORE invalidating old OTPs or recording this OTP request so failed sends
  // never lock the user out or consume their hourly OTP allowance.
  const sendResult = await emailSender({
    to: normalizedEmail,
    subject: template.subject,
    text: template.text,
    html: template.html,
    purpose: "otp",
  });

  await otpRepo.invalidateActiveOtps(normalizedEmail, input.purpose, now);

  await otpRepo.createOtp({
    email: normalizedEmail,
    purpose: input.purpose,
    codeHash,
    demoPlainCode: isDemoOtpHelperEnabled() ? code : null,
    expiresAt,
    maxAttempts: OTP_MAX_ATTEMPTS,
  });

  return {
    expiresAt,
    deliveryProvider: sendResult.provider,
    ...(process.env.NODE_ENV === "test" ? { devCode: code } : {}),
    ...(isDemoMode() && sendResult.provider === "console" ? { demoOtpCode: code } : {}),
  };
}

export async function getLatestDemoOtps(
  limit = 5,
  otpRepo: Pick<typeof otpRepository, "listLatestDemoOtps"> = otpRepository,
  env: Record<string, string | undefined> = process.env
) {
  if (!isDemoOtpHelperEnabled(env)) {
    throw new NotFoundError("Demo OTP helper is disabled.");
  }
  const rows = await otpRepo.listLatestDemoOtps(limit);
  return rows.map((r) => ({
    id: r.id,
    email: r.email,
    purpose: r.purpose,
    code: r.demoPlainCode ?? "",
    createdAt: r.createdAt.toISOString(),
    expiresAt: r.expiresAt.toISOString(),
    consumed: r.consumedAt !== null,
  }));
}

export async function verifyOtp(
  input: { email: string; purpose: OtpPurpose; code: string; now?: Date; clock?: Clock },
  otpRepo: OtpRepoLike = otpRepository
): Promise<void> {
  const now = resolveNow(input.clock, input.now);
  const normalizedEmail = input.email.trim().toLowerCase();

  const latest = await otpRepo.findLatestByEmailAndPurpose(normalizedEmail, input.purpose);
  if (!latest || latest.consumedAt !== null) {
    throw new BadRequestError("Invalid or expired OTP code.", "OTP_INVALID");
  }

  if (latest.expiresAt.getTime() <= now.getTime()) {
    await otpRepo.markConsumed(latest.id, now);
    throw new BadRequestError(
      "This OTP code has expired. Please request a new one.",
      "OTP_EXPIRED"
    );
  }

  if (latest.attempts >= latest.maxAttempts) {
    await otpRepo.markConsumed(latest.id, now);
    throw new BadRequestError(
      "Maximum OTP attempts exceeded. Please request a new OTP.",
      "OTP_ATTEMPTS_EXCEEDED"
    );
  }

  const candidateHash = hashOtpCode(normalizedEmail, input.purpose, input.code);
  const isMatch = timingSafeEqualStr(candidateHash, latest.codeHash);

  if (!isMatch) {
    const updated = await otpRepo.incrementAttempts(latest.id);
    if (updated.attempts >= updated.maxAttempts) {
      await otpRepo.markConsumed(latest.id, now);
      throw new BadRequestError(
        "Maximum OTP attempts exceeded. Please request a new OTP.",
        "OTP_ATTEMPTS_EXCEEDED"
      );
    }
    const remaining = updated.maxAttempts - updated.attempts;
    throw new BadRequestError(
      `Incorrect OTP code. ${remaining} attempt(s) remaining.`,
      "OTP_INVALID"
    );
  }

  await otpRepo.markConsumed(latest.id, now);
}
