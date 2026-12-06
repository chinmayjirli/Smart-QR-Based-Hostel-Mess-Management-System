import { z } from "zod";
import type { EmailDriver } from "@/lib/email/types";

export const DEFAULT_EMAIL_FROM_NAME = "Hostel Mess Portal";

const RESERVED_EXACT_DOMAINS = new Set(["example.com", "example.org", "example.net"]);
const RESERVED_SUFFIX_DOMAINS = [
  ".example.com",
  ".example.org",
  ".example.net",
  ".test",
  ".invalid",
  ".example",
];

/**
 * Prevents attempting SMTP delivery to RFC 2606 / seeded demo reserved domains.
 */
export function isReservedEmailDomain(email: string): boolean {
  const trimmed = email.trim().toLowerCase();
  const atIdx = trimmed.lastIndexOf("@");
  if (atIdx === -1) return false;
  const host = trimmed.slice(atIdx + 1).replace(/\.+$/, "");
  if (!host) return false;
  if (RESERVED_EXACT_DOMAINS.has(host)) return true;
  return RESERVED_SUFFIX_DOMAINS.some((suffix) => host.endsWith(suffix));
}

export function stripAppPasswordSpaces(password: string): string {
  return password.replace(/\s+/g, "");
}

function isMissingOrPlaceholder(val: string | undefined): boolean {
  if (!val || !val.trim()) return true;
  return val.includes("replace-with-") || val.includes("your-mess-portal@gmail.com");
}

function sanitizeDisplayName(name: string): string {
  return name.replace(/[\r\n"]/g, "").trim() || DEFAULT_EMAIL_FROM_NAME;
}

export interface GmailValidatedConfig {
  gmailUser: string;
  gmailAppPassword: string;
  fromName: string;
  fromAddress: string;
}

const gmailUserSchema = z
  .string({ required_error: "GMAIL_USER is missing." })
  .trim()
  .min(1, "GMAIL_USER is missing.")
  .email("GMAIL_USER must be a valid email address.")
  .refine((val) => !isMissingOrPlaceholder(val), "GMAIL_USER is still set to a placeholder.");

const gmailPasswordSchema = z
  .string({ required_error: "GMAIL_APP_PASSWORD is missing." })
  .refine(
    (val) => !isMissingOrPlaceholder(val),
    "GMAIL_APP_PASSWORD is missing or still set to a placeholder."
  )
  .transform((val) => stripAppPasswordSpaces(val))
  .refine(
    (val) => val.length === 16,
    "GMAIL_APP_PASSWORD must be exactly 16 characters after removing spaces."
  );

const fromNameSchema = z
  .string()
  .optional()
  .transform((val) => sanitizeDisplayName(val ?? DEFAULT_EMAIL_FROM_NAME));

const emailDriverSchema = z.enum(["gmail", "console"], {
  errorMap: () => ({ message: "EMAIL_DRIVER must be either 'gmail' or 'console'." }),
});

/**
 * Resolves the active mail driver without leaking credential values.
 * Console mode is allowed in local dev/test and strictly forbidden in production.
 */
export function resolveEmailDriver(
  env: Record<string, string | undefined> = process.env
): EmailDriver {
  const isProd = env.NODE_ENV === "production";
  const rawDriver = env.EMAIL_DRIVER?.trim().toLowerCase();

  if (rawDriver) {
    const parsed = emailDriverSchema.safeParse(rawDriver);
    if (!parsed.success) {
      throw new Error(parsed.error.issues[0]?.message ?? "EMAIL_DRIVER is invalid.");
    }
    if (isProd && parsed.data === "console") {
      throw new Error("EMAIL_DRIVER cannot be set to 'console' in production.");
    }
    return parsed.data;
  }

  if (isProd) {
    return "gmail";
  }

  if (env.NODE_ENV === "test") {
    return "console";
  }

  const hasCreds =
    !isMissingOrPlaceholder(env.GMAIL_USER) && !isMissingOrPlaceholder(env.GMAIL_APP_PASSWORD);
  return hasCreds ? "gmail" : "console";
}

/**
 * Validates Gmail SMTP environment variables with Zod and fails with clear field-named
 * messages that never include secret values.
 */
export function validateGmailEnv(
  env: Record<string, string | undefined> = process.env
): GmailValidatedConfig {
  const errors: string[] = [];

  const userRes = gmailUserSchema.safeParse(env.GMAIL_USER);
  if (!userRes.success) {
    errors.push(userRes.error.issues[0]?.message ?? "GMAIL_USER is invalid.");
  }

  const passRes = gmailPasswordSchema.safeParse(env.GMAIL_APP_PASSWORD);
  if (!passRes.success) {
    errors.push(passRes.error.issues[0]?.message ?? "GMAIL_APP_PASSWORD is invalid.");
  }

  const fromNameRes = fromNameSchema.safeParse(env.EMAIL_FROM_NAME);
  const fromName = fromNameRes.success ? fromNameRes.data : DEFAULT_EMAIL_FROM_NAME;

  if (errors.length > 0) {
    throw new Error(`Email configuration error: ${errors.join(" ")}`);
  }

  const gmailUser = userRes.data!;
  const gmailAppPassword = passRes.data!;

  return {
    gmailUser,
    gmailAppPassword,
    fromName,
    fromAddress: `${fromName} <${gmailUser}>`,
  };
}

export function getAppEmailName(env: Record<string, string | undefined> = process.env): string {
  return sanitizeDisplayName(env.EMAIL_FROM_NAME ?? DEFAULT_EMAIL_FROM_NAME);
}
