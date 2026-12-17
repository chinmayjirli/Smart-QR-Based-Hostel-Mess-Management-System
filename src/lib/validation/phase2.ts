import { ComplaintStatus, MealType, PaymentMode, PlanType } from "@prisma/client";
import { z } from "zod";
import { istDateStringSchema, rupeeAmountSchema } from "@/lib/validation/admin";

export const cancelSlotItemSchema = z.object({
  mealDate: istDateStringSchema,
  mealType: z.nativeEnum(MealType),
});

export const cancelMealsSchema = z.union([
  z.object({
    dates: z.array(istDateStringSchema).min(1).max(31),
    meals: z.array(z.nativeEnum(MealType)).min(1).max(3),
  }),
  z.object({
    slots: z.array(cancelSlotItemSchema).min(1).max(93),
    partialOk: z.boolean().optional(),
  }),
]);

export const uncancelMealSchema = z.object({
  mealDate: istDateStringSchema,
  mealType: z.nativeEnum(MealType),
});

export const qrPassRequestSchema = z.object({
  mealDate: istDateStringSchema,
  mealType: z.nativeEnum(MealType),
});

export const qrAvailabilityQuerySchema = z.object({
  date: istDateStringSchema.optional(),
});

export const prebookGuestsSchema = z.object({
  mealDate: istDateStringSchema,
  mealType: z.nativeEnum(MealType),
  guestCount: z.number().int().min(1).max(10),
  paymentMode: z.nativeEnum(PaymentMode),
});

export const walkInGuestSchema = z.object({
  mealDate: istDateStringSchema,
  mealType: z.nativeEnum(MealType),
  guestCount: z.number().int().min(1).max(20),
  paymentMode: z.nativeEnum(PaymentMode),
  hostMessId: z.string().trim().max(24).optional(),
});

export const dailyMenuSchema = z.object({
  mealDate: istDateStringSchema,
  mealType: z.nativeEnum(MealType),
  dishes: z.array(z.string().trim().min(1).max(80)).min(1).max(30),
});

export const templateMenuSchema = z.object({
  dayOfWeek: z.number().int().min(0).max(6),
  mealType: z.nativeEnum(MealType),
  dishes: z.array(z.string().trim().min(1).max(80)).min(1).max(30),
});

export const cycleMenuSchema = z.object({
  cycleLength: z.number().int().min(2).max(30),
  anchorDate: istDateStringSchema,
  entries: z.array(
    z.object({
      dayIndex: z.number().int().min(0).max(29),
      mealType: z.nativeEnum(MealType),
      dishes: z.array(z.string().trim().min(1).max(80)).max(30),
    })
  ),
});

export const closeMealSchema = z.object({
  mealDate: istDateStringSchema,
  mealType: z.nativeEnum(MealType),
  reason: z.string().trim().min(3).max(300),
});

export const adminMealToggleSchema = z.object({
  mealDate: istDateStringSchema,
  mealType: z.nativeEnum(MealType),
  action: z.enum(["CANCEL", "ADD"]),
  reason: z.string().trim().min(3).max(300),
});

export const renewSubscriptionSchema = z.object({
  planType: z.nativeEnum(PlanType),
  amountPaidRupees: rupeeAmountSchema,
  paymentMode: z.nativeEnum(PaymentMode),
  referenceNote: z.string().trim().max(200).optional(),
});

export const scanQrSchema = z.object({
  token: z
    .string()
    .trim()
    .min(5, "Invalid QR code format.")
    .max(2048, "QR token exceeds 2048 characters.")
    .refine((value) => value.startsWith("v1."), "Unsupported QR format (expected v1 pass token)."),
  demoMealOverride: z.enum(["REAL_TIME", "BREAKFAST", "LUNCH", "DINNER"]).optional(),
});

export const manualScannerSchema = z.object({
  messId: z.string().trim().min(4).max(24),
  mealDate: istDateStringSchema,
  mealType: z.nativeEnum(MealType),
  action: z.enum(["LOOKUP", "MANUAL_SERVE", "LATE_OVERRIDE"]),
  reason: z.string().trim().max(300).optional(),
});

export const markRefundPaidSchema = z.object({
  termId: z.string().min(1),
  studentProfileId: z.string().min(1),
  referenceNote: z.string().trim().min(2).max(200),
});

export const midPlanLeaveSchema = z.object({
  referenceNote: z.string().trim().min(2).max(200),
});

export const complaintSchema = z.object({
  subject: z.string().trim().min(3).max(120),
  message: z.string().trim().min(5).max(2000),
});

export const reopenMealSchema = z.object({
  mealDate: istDateStringSchema,
  mealType: z.nativeEnum(MealType),
  reason: z.string().trim().min(3).max(300).optional(),
});

export const updateComplaintStatusSchema = z.object({
  status: z.nativeEnum(ComplaintStatus),
  adminResponse: z.string().trim().max(2000).optional().nullable(),
});
