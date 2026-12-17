import { ApprovalStatus, MealType, PaymentMode, PlanType, Role, SubscriptionStatus } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db/prisma";
import { computeSequentialCappedRefund } from "@/lib/money/paise";
import { encryptPhone, hashPassword } from "@/lib/security/crypto";
import { addIstDays, istDateTimeToUtcDate } from "@/lib/time/ist";
import { userRepository } from "@/repositories/user.repository";
import { approvePendingStudent } from "@/services/approval.service";
import {
  cancelMealSlotsForStudent,
  closeMealForAll,
  countPlatesSavedInIstMonth,
  getStudentRefundBalancePaise,
  uncancelMealForStudent,
} from "@/services/cancellation.service";

async function resetDb() {
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      "realtime_events",
      "notifications",
      "qr_passes",
      "meal_snapshots",
      "cancellations",
      "menu_items",
      "meal_settings",
      "subscriptions",
      "plans",
      "student_profiles",
      "users"
    RESTART IDENTITY CASCADE;
  `);
  await prisma.$executeRawUnsafe(`ALTER SEQUENCE "mess_id_seq" RESTART WITH 1;`);
}

async function setupTwoStudents(feePaise = 10000) {
  const pwHash = await hashPassword("Pass1234!");
  const admin = await prisma.user.create({
    data: {
      email: "admin-meals@test.edu",
      name: "Admin",
      passwordHash: pwHash,
      role: Role.ADMIN,
      isActive: true,
      emailVerifiedAt: new Date(),
    },
  });

  await prisma.plan.create({
    data: {
      type: PlanType.MONTHLY,
      name: "Monthly",
      durationDays: 30,
      feePaise,
      graceDays: 5,
      isActive: true,
    },
  });

  await prisma.mealSetting.create({
    data: {
      effectiveFrom: "2026-01-01",
      breakfastStartMin: 450,
      breakfastEndMin: 630,
      lunchStartMin: 750,
      lunchEndMin: 900,
      dinnerStartMin: 1200,
      dinnerEndMin: 1290,
      cutoffMinutesBefore: 240,
      guestCutoffMinutesBefore: 120,
      maxGuestsPerHostPerMeal: 3,
      refundValuePaise: 4000,
      guestMealFeePaise: 6000,
      defaultPlanType: PlanType.MONTHLY,
    },
  });

  const createStudent = async (idx: number) => {
    const { user, profile: prof } = await userRepository.createStudentWithProfile({
      email: `student${idx}@test.edu`,
      name: `Student ${idx}`,
      passwordHash: pwHash,
      usn: `1MS24CS00${idx}`,
      roomNumber: `A-10${idx}`,
      phoneEncrypted: encryptPhone(`987654321${idx}`),
      photoThumbPath: "t.webp",
      photoFullPath: "f.webp",
      consentAcceptedAt: new Date(),
    });
    await prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date() } });
    await approvePendingStudent({
      profileId: prof.id,
      adminUserId: admin.id,
      planType: PlanType.MONTHLY,
      amountPaidPaise: feePaise,
      paymentMode: PaymentMode.UPI,
      startDate: "2026-12-01",
      ipAddress: "127.0.0.1",
      now: istDateTimeToUtcDate("2026-12-01", 8 * 60),
    });
    await prisma.studentProfile.update({
      where: { id: prof.id },
      data: { approvalStatus: ApprovalStatus.APPROVED },
    });
    await prisma.subscription.updateMany({
      where: { studentId: prof.id },
      data: { status: SubscriptionStatus.ACTIVE, endDate: "2027-02-01" },
    });
    return { user, profile: prof };
  };

  const s1 = await createStudent(1);
  const s2 = await createStudent(2);
  return { admin, s1, s2 };
}

describe("Cancel Meal Explicit Slots, Refund Cap & Plates Saved Integration", () => {
  beforeEach(async () => {
    await resetDb();
  });

  afterAll(async () => {
    await resetDb();
  });

  it("cancels explicit slots idempotently on retry (no double credit), reports partial cut-off failures, and matches capped refund preview", async () => {
    // Fee cap ₹100 (10000 paise); refund per meal ₹40 (4000 paise)
    const { s1 } = await setupTwoStudents(10000);
    // Current time: 2026-12-17 09:00 IST (Lunch cut-off 08:30 IST already passed; Dinner 16:00 IST & 2026-12-18 meals open)
    const now = istDateTimeToUtcDate("2026-12-17", 9 * 60);

    // 1. Cancel 1 meal first -> balance ₹40 (4000 paise)
    const firstBatch = await cancelMealSlotsForStudent({
      userId: s1.user.id,
      slots: [{ mealDate: "2026-12-18", mealType: MealType.BREAKFAST }],
      ipAddress: "127.0.0.1",
      now,
    });
    expect(firstBatch.cancelled).toHaveLength(1);
    expect(firstBatch.refundBalancePaise).toBe(4000);

    // 2. Preview cancelling 2 more open slots (4000 + 4000 -> capped at remaining 6000 => 4000 + 2000) + 1 expired Lunch slot
    const preview = computeSequentialCappedRefund({
      currentBalancePaise: firstBatch.refundBalancePaise,
      feePaidCapPaise: 10000,
      perSlotEstimatedRefundPaise: [4000, 4000],
    });
    expect(preview.totalRefundPaise).toBe(6000);
    expect(preview.perSlotCreditsPaise).toEqual([4000, 2000]);

    const secondBatch = await cancelMealSlotsForStudent({
      userId: s1.user.id,
      slots: [
        { mealDate: "2026-12-17", mealType: MealType.LUNCH }, // expired
        { mealDate: "2026-12-17", mealType: MealType.DINNER }, // open -> +4000
        { mealDate: "2026-12-18", mealType: MealType.LUNCH }, // open -> capped +2000
      ],
      ipAddress: "127.0.0.1",
      now,
    });

    expect(secondBatch.failed).toHaveLength(1);
    expect(secondBatch.failed[0]).toMatchObject({
      mealDate: "2026-12-17",
      mealType: MealType.LUNCH,
      code: "CUTOFF_PASSED",
    });
    expect(secondBatch.cancelled.map((c) => c.refundPaise)).toEqual([4000, 2000]);
    const actualCredited = secondBatch.cancelled.reduce((sum, c) => sum + c.refundPaise, 0);
    expect(actualCredited).toBe(preview.totalRefundPaise);
    expect(secondBatch.refundBalancePaise).toBe(10000);

    // 3. Retrying the exact same open slots must NOT double cancel or double credit
    const retryBatch = await cancelMealSlotsForStudent({
      userId: s1.user.id,
      slots: [
        { mealDate: "2026-12-17", mealType: MealType.DINNER },
        { mealDate: "2026-12-18", mealType: MealType.LUNCH },
      ],
      ipAddress: "127.0.0.1",
      now,
    });
    expect(retryBatch.cancelled).toHaveLength(0);
    expect(retryBatch.alreadyCancelled).toHaveLength(2);
    const finalBalance = await getStudentRefundBalancePaise(s1.profile.id);
    expect(finalBalance.totalCreditPaise).toBe(10000);
  });

  it("counts 'Plates saved this month' for only this student in the current IST month, excluding closures and undone meals", async () => {
    const { admin, s1, s2 } = await setupTwoStudents(300000);
    const now = istDateTimeToUtcDate("2026-12-17", 9 * 60);

    // Student 1 cancels 2 meals in December (2026-12-18 BREAKFAST & LUNCH) + 1 meal in January next month
    await cancelMealSlotsForStudent({
      userId: s1.user.id,
      slots: [
        { mealDate: "2026-12-18", mealType: MealType.BREAKFAST },
        { mealDate: "2026-12-18", mealType: MealType.LUNCH },
        { mealDate: addIstDays("2026-12-17", 20), mealType: MealType.DINNER }, // 2027-01-06
      ],
      ipAddress: "127.0.0.1",
      now,
    });

    // Student 1 undoes 1 December meal -> should be excluded
    await uncancelMealForStudent({
      userId: s1.user.id,
      mealDate: "2026-12-18",
      mealType: MealType.LUNCH,
      now,
    });

    // Student 2 cancels 2 December meals -> must not count toward Student 1
    await cancelMealSlotsForStudent({
      userId: s2.user.id,
      slots: [
        { mealDate: "2026-12-19", mealType: MealType.BREAKFAST },
        { mealDate: "2026-12-19", mealType: MealType.LUNCH },
      ],
      ipAddress: "127.0.0.1",
      now,
    });

    // Admin closes 2026-12-20 DINNER for all -> inserts admin closure rows that must be excluded
    await closeMealForAll({
      adminUserId: admin.id,
      mealDate: "2026-12-20",
      mealType: MealType.DINNER,
      reason: "Deep cleaning",
      ipAddress: "127.0.0.1",
      now,
    });

    const s1Count = await countPlatesSavedInIstMonth(s1.profile.id, now);
    const s2Count = await countPlatesSavedInIstMonth(s2.profile.id, now);

    // Only 2026-12-18 BREAKFAST remains active & valid in Dec for s1
    expect(s1Count).toBe(1);
    expect(s2Count).toBe(2);
  });
});
