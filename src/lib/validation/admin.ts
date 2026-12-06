import { ApprovalStatus, PaymentMode, PlanType } from "@prisma/client";
import { z } from "zod";
import { parseIstDateParts } from "@/lib/time/ist";
import { rupeesToPaise } from "@/lib/money/paise";
import { emailSchema, passwordSchema, phoneSchema, usnSchema } from "@/lib/validation/auth";

export const istDateStringSchema = z
  .string()
  .trim()
  .refine((val) => {
    try {
      parseIstDateParts(val);
      return true;
    } catch {
      return false;
    }
  }, "Invalid IST date (expected YYYY-MM-DD)");

export const rupeeAmountSchema = z.union([z.string(), z.number()]).transform((val, ctx) => {
  try {
    return rupeesToPaise(val);
  } catch (err) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: err instanceof Error ? err.message : "Invalid rupee amount",
    });
    return z.NEVER;
  }
});

export const approveStudentSchema = z.object({
  planType: z.nativeEnum(PlanType),
  amountPaidRupees: rupeeAmountSchema,
  paymentMode: z.nativeEnum(PaymentMode),
  referenceNote: z.string().trim().max(200).optional(),
  startDate: istDateStringSchema,
});

export const rejectStudentSchema = z.object({
  reason: z.string().trim().min(3, "Rejection reason is required").max(500),
  releaseUsn: z.boolean().optional().default(false),
});

export const suspendStudentSchema = z.object({
  reason: z.string().trim().min(3, "Suspension reason is required").max(500),
});

export const editApprovalSchema = z.object({
  subscriptionId: z.string().min(1),
  planType: z.nativeEnum(PlanType),
  amountPaidRupees: rupeeAmountSchema,
  paymentMode: z.nativeEnum(PaymentMode),
  referenceNote: z.string().trim().max(200).optional(),
  startDate: istDateStringSchema,
  adminPassword: z.string().min(1, "Admin password re-entry is required"),
});

export const voidApprovalSchema = z.object({
  subscriptionId: z.string().min(1),
  reason: z.string().trim().min(3, "Void reason is required").max(500),
  newStatus: z
    .enum([ApprovalStatus.PENDING, ApprovalStatus.REJECTED])
    .default(ApprovalStatus.PENDING),
  adminPassword: z.string().min(1, "Admin password re-entry is required"),
});

export const updatePlanSchema = z.object({
  type: z.nativeEnum(PlanType),
  name: z.string().trim().min(2).max(80),
  durationDays: z.number().int().min(1).max(366),
  feeRupees: rupeeAmountSchema,
  graceDays: z.number().int().min(0).max(30),
  isActive: z.boolean(),
});

export const updateMealSettingsSchema = z.object({
  effectiveFrom: istDateStringSchema.optional(),
  breakfastStartMin: z.number().int().min(0).max(1439),
  breakfastEndMin: z.number().int().min(0).max(1439),
  lunchStartMin: z.number().int().min(0).max(1439),
  lunchEndMin: z.number().int().min(0).max(1439),
  dinnerStartMin: z.number().int().min(0).max(1439),
  dinnerEndMin: z.number().int().min(0).max(1439),
  cutoffMinutesBefore: z.number().int().min(30).max(720),
  guestCutoffMinutesBefore: z.number().int().min(30).max(720),
  maxGuestsPerHostPerMeal: z.number().int().min(1).max(10),
  refundValueRupees: rupeeAmountSchema,
  guestMealFeeRupees: rupeeAmountSchema,
  defaultPlanType: z.nativeEnum(PlanType).optional(),
  emailAdminOnNewReg: z.boolean().optional(),
});

export const upsertTermSchema = z
  .object({
    id: z.string().optional(),
    name: z.string().trim().min(2).max(100),
    startDate: istDateStringSchema,
    endDate: istDateStringSchema,
    isActive: z.boolean().default(true),
  })
  .refine((d) => d.endDate >= d.startDate, {
    message: "Term end date must be on or after start date.",
    path: ["endDate"],
  });

export const requestAddAdminOtpSchema = z.object({
  adminPassword: z.string().min(1, "Current admin password is required"),
});

export const createAdminSchema = z.object({
  adminPassword: z.string().min(1, "Current admin password is required"),
  otpCode: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter the 6-digit OTP code"),
  name: z.string().trim().min(2).max(80),
  email: emailSchema,
  password: passwordSchema,
});

export const toggleAdminActiveSchema = z.object({
  adminPassword: z.string().min(1, "Current admin password is required"),
  isActive: z.boolean(),
});

export const adminUpdateStudentEmailSchema = z.object({
  newEmail: emailSchema,
  reason: z.string().trim().min(3, "Reason is required").max(300),
  isLostEmailRecovery: z.boolean().default(false),
  adminPassword: z.string().min(1, "Admin password re-entry is required"),
});

export const studentReapplySchema = z.object({
  name: z.string().trim().min(2).max(80),
  usn: usnSchema.optional(),
  roomNumber: z.string().trim().min(1).max(20),
  phone: phoneSchema.optional(),
});
