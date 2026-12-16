import { z } from "zod";

export const usnSchema = z
  .string()
  .trim()
  .transform((val) => val.toUpperCase())
  .refine((val) => /^[1-4][A-Z]{2}(?:1[89]|2[0-9])[A-Z]{2}[0-9]{3}$/.test(val), {
    message: "Enter a valid college USN (e.g. 2BA24CS033).",
  });

export const phoneSchema = z
  .string()
  .trim()
  .regex(/^[0-9+\-\s]{10,15}$/, "Enter a valid 10 to 15 digit phone number")
  .transform((val) => val.replace(/[\s-]/g, ""));

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email("Enter a valid email address")
  .max(120, "Email is too long");

export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(128, "Password must be at most 128 characters");

export const registerFieldsSchema = z.object({
  name: z.string().trim().min(2, "Full name is required").max(80),
  usn: usnSchema,
  roomNumber: z.string().trim().min(1, "Room number is required").max(20),
  phone: phoneSchema,
  email: emailSchema,
  password: passwordSchema,
  consentAccepted: z.boolean().refine((val) => val === true, {
    message: "You must accept the personal data consent notice.",
  }),
  turnstileToken: z.string().min(1, "Please complete the Turnstile verification."),
});

export const otpVerifySchema = z.object({
  email: emailSchema,
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter the 6-digit OTP code."),
});

export const otpResendSchema = z.object({
  email: emailSchema,
  purpose: z.enum(["REGISTRATION", "PASSWORD_RESET", "LOGIN"]),
  challengeToken: z.string().optional(),
});

export const loginPasswordSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Password is required"),
  turnstileToken: z.string().optional(),
  portal: z.enum(["ADMIN", "STUDENT"]).optional(),
});

export const loginOtpSchema = z.object({
  challengeToken: z.string().min(10, "Login session expired. Please sign in again."),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter the 6-digit OTP code."),
  rememberDevice: z.boolean().optional().default(false),
});

export const passwordResetRequestSchema = z.object({
  email: emailSchema,
  turnstileToken: z.string().min(1, "Please complete the Turnstile verification."),
});

export const passwordResetConfirmSchema = z.object({
  email: emailSchema,
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter the 6-digit OTP code."),
  newPassword: passwordSchema,
});
