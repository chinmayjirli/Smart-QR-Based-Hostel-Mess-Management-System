import { ApprovalStatus, MealType, PaymentMode, PlanType, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db/prisma";
import { generateRotatingQrToken } from "@/lib/qr/totp";
import { encryptPhone, hashPassword } from "@/lib/security/crypto";
import { istDateTimeToUtcDate } from "@/lib/time/ist";
import { userRepository } from "@/repositories/user.repository";
import { approvePendingStudent } from "@/services/approval.service";
import {
  adminToggleStudentMeal,
  cancelMealsForStudent,
  getStudentRefundBalancePaise,
  uncancelMealForStudent,
} from "@/services/cancellation.service";
import { getMealCountsAndEnsureSnapshot } from "@/services/counts.service";
import { prebookGuestsForStudent } from "@/services/guest.service";
import { upsertDailyMenu } from "@/services/menu.service";
import { issueOrGetStudentQrPass, scanQrPass } from "@/services/qr.service";
import { markStudentRefundPaid } from "@/services/refund.service";

async function resetTestDatabase() {
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      "trusted_devices",
      "rate_limits",
      "otp_codes",
      "complaints",
      "ratings",
      "notifications",
      "refunds",
      "guests",
      "qr_passes",
      "meal_snapshots",
      "cancellations",
      "menu_history",
      "menu_cycles",
      "menu_templates",
      "menu_items",
      "terms",
      "meal_settings",
      "subscriptions",
      "plans",
      "student_profiles",
      "users"
    RESTART IDENTITY CASCADE;
  `);
  await prisma.$executeRawUnsafe(`ALTER SEQUENCE "mess_id_seq" RESTART WITH 1;`);
}

async function setupMessFixture(feePaise = 300000) {
  const pwHash = await hashPassword("Pass1234!");
  const admin = await prisma.user.create({
    data: {
      email: "admin@test.edu",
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
      breakfastStartMin: 450, // 7:30 AM
      breakfastEndMin: 630, // 10:30 AM
      lunchStartMin: 750, // 12:30 PM
      lunchEndMin: 900, // 3:00 PM
      dinnerStartMin: 1200, // 8:00 PM
      dinnerEndMin: 1290, // 9:30 PM
      cutoffMinutesBefore: 240, // 4 hours
      guestCutoffMinutesBefore: 120, // 2 hours
      maxGuestsPerHostPerMeal: 3,
      refundValuePaise: 4000, // ₹40.00
      guestMealFeePaise: 6000, // ₹60.00
      createdById: admin.id,
    },
  });

  const term = await prisma.term.create({
    data: {
      name: "Term 1",
      startDate: "2026-12-01",
      endDate: "2026-12-31",
      isActive: true,
      createdById: admin.id,
    },
  });

  const { user, profile } = await userRepository.createStudentWithProfile({
    email: "student@test.edu",
    name: "Test Student",
    passwordHash: pwHash,
    usn: "1MS23CS999",
    roomNumber: "A-12",
    phoneEncrypted: encryptPhone("9876543210"),
    photoThumbPath: "students/00000000000000000000000000000001/thumb.webp",
    photoFullPath: "students/00000000000000000000000000000001/full.webp",
    preferredPlanType: PlanType.MONTHLY,
    consentAcceptedAt: new Date(),
  });

  await approvePendingStudent({
    profileId: profile.id,
    adminUserId: admin.id,
    planType: PlanType.MONTHLY,
    amountPaidPaise: feePaise,
    paymentMode: PaymentMode.UPI,
    startDate: "2026-12-01",
    ipAddress: "127.0.0.1",
  });

  return { admin, studentUser: user, studentProfile: profile, term };
}

describe("Phase 2 Real-PostgreSQL Integration Tests", () => {
  beforeEach(async () => {
    await resetTestDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("prevents duplicate QR pass creation when two devices request concurrently", async () => {
    const { studentUser, studentProfile } = await setupMessFixture();
    // 2026-12-10 Lunch (12:30-15:00 IST, cut-off 08:30 IST). Request at 10:00 IST (post-cutoff)
    const afterCutoff = istDateTimeToUtcDate("2026-12-10", 10 * 60);

    const [p1, p2] = await Promise.all([
      issueOrGetStudentQrPass({
        userId: studentUser.id,
        mealDate: "2026-12-10",
        mealType: MealType.LUNCH,
        now: afterCutoff,
      }),
      issueOrGetStudentQrPass({
        userId: studentUser.id,
        mealDate: "2026-12-10",
        mealType: MealType.LUNCH,
        now: afterCutoff,
      }),
    ]);

    expect(p1.pass.id).toBe(p2.pass.id);
    expect(p1.pass.code).toBe(p2.pass.code);

    const countInDb = await prisma.qrPass.count({
      where: { studentId: studentProfile.id, mealDate: "2026-12-10", mealType: MealType.LUNCH },
    });
    expect(countInDb).toBe(1);
  });

  it("enforces atomic double QR scan: only one scan succeeds and second returns ALREADY_SERVED", async () => {
    const { admin, studentUser } = await setupMessFixture();
    const issueTime = istDateTimeToUtcDate("2026-12-10", 10 * 60);
    const issued = await issueOrGetStudentQrPass({
      userId: studentUser.id,
      mealDate: "2026-12-10",
      mealType: MealType.LUNCH,
      now: issueTime,
    });

    // Scan during lunch window (13:00 IST) concurrently from two scanners
    const scanTime = istDateTimeToUtcDate("2026-12-10", 13 * 60);
    const live = await generateRotatingQrToken(
      issued.pass.code,
      issued.pass.secret,
      scanTime.getTime()
    );

    const [r1, r2] = await Promise.all([
      scanQrPass({
        adminUserId: admin.id,
        token: live.token,
        ipAddress: "127.0.0.1",
        now: scanTime,
      }),
      scanQrPass({
        adminUserId: admin.id,
        token: live.token,
        ipAddress: "127.0.0.1",
        now: scanTime,
      }),
    ]);

    const verdicts = [r1.verdict, r2.verdict].sort();
    expect(verdicts).toEqual(["ALREADY_SERVED", "VALID"]);
  });

  it("enforces strict cut-off boundary and locks MealSnapshot against post-cutoff late changes", async () => {
    const { admin, studentUser, studentProfile } = await setupMessFixture();
    // 2026-12-10 Breakfast starts 07:30 IST -> cut-off 03:30 IST (210m)
    const exactCutoff = istDateTimeToUtcDate("2026-12-10", 3 * 60 + 30);
    const oneMsBefore = new Date(exactCutoff.getTime() - 1);

    // Cancel at exact cut-off -> REJECTED
    await expect(
      cancelMealsForStudent({
        userId: studentUser.id,
        dates: ["2026-12-10"],
        meals: [MealType.BREAKFAST],
        ipAddress: "127.0.0.1",
        now: exactCutoff,
      })
    ).rejects.toThrow(/Cut-off passed/i);

    // Cancel 1 ms strictly before cut-off -> ALLOWED
    const cancelled = await cancelMealsForStudent({
      userId: studentUser.id,
      dates: ["2026-12-10"],
      meals: [MealType.BREAKFAST],
      ipAddress: "127.0.0.1",
      now: oneMsBefore,
    });
    expect(cancelled).toHaveLength(1);

    // Un-cancel at exact cut-off -> REJECTED
    await expect(
      uncancelMealForStudent({
        userId: studentUser.id,
        mealDate: "2026-12-10",
        mealType: MealType.BREAKFAST,
        now: exactCutoff,
      })
    ).rejects.toThrow(/Cut-off passed/i);

    // Snapshot locked after cut-off
    const afterCutoff = new Date(exactCutoff.getTime() + 60_000);
    const locked = await getMealCountsAndEnsureSnapshot(
      "2026-12-10",
      MealType.BREAKFAST,
      afterCutoff
    );
    expect(locked.isLocked).toBe(true);
    expect(locked.cancelledCount).toBe(1);
    expect(locked.prepCount).toBe(0);

    // Admin late-add after cut-off creates QR and shows as lateAddition without mutating locked snapshot
    await adminToggleStudentMeal({
      adminUserId: admin.id,
      studentProfileId: studentProfile.id,
      mealDate: "2026-12-10",
      mealType: MealType.BREAKFAST,
      action: "ADD",
      reason: "Student returned early",
      ipAddress: "127.0.0.1",
      now: afterCutoff,
    });

    const afterLateAdd = await getMealCountsAndEnsureSnapshot(
      "2026-12-10",
      MealType.BREAKFAST,
      afterCutoff
    );
    expect(afterLateAdd.prepCount).toBe(0); // locked snapshot unchanged
    expect(afterLateAdd.lateAdditions).toBe(1);
    expect(afterLateAdd.effectiveServeCount).toBe(1);
  });

  it("caps refund credit at fee paid, reverses on un-cancel, and makes settled refunds immutable", async () => {
    // Fee paid = ₹100.00 (10000 paise), per-meal refund = ₹40.00 (4000 paise)
    const { admin, studentUser, studentProfile, term } = await setupMessFixture(10000);
    const beforeAllCutoffs = istDateTimeToUtcDate("2026-12-09", 10 * 60);

    // Cancel 4 meals -> 4000 + 4000 + 2000 (capped!) + 0 = 10000 paise
    const cancelled = await cancelMealsForStudent({
      userId: studentUser.id,
      dates: ["2026-12-10", "2026-12-11"],
      meals: [MealType.BREAKFAST, MealType.LUNCH],
      ipAddress: "127.0.0.1",
      now: beforeAllCutoffs,
    });

    expect(cancelled.map((c) => c.refundPaise)).toEqual([4000, 4000, 2000, 0]);
    const bal1 = await getStudentRefundBalancePaise(studentProfile.id);
    expect(bal1.totalCreditPaise).toBe(10000);

    // Un-cancel 1st meal (4000 paise) -> balance drops to 6000 paise
    await uncancelMealForStudent({
      userId: studentUser.id,
      mealDate: "2026-12-10",
      mealType: MealType.BREAKFAST,
      now: beforeAllCutoffs,
    });
    const bal2 = await getStudentRefundBalancePaise(studentProfile.id);
    expect(bal2.totalCreditPaise).toBe(6000);

    // Mark refund paid -> immutable
    const refund = await markStudentRefundPaid({
      adminUserId: admin.id,
      termId: term.id,
      studentProfileId: studentProfile.id,
      referenceNote: "UPI-REF-9988",
      ipAddress: "127.0.0.1",
    });
    expect(refund.amountPaise).toBe(6000);

    await expect(
      markStudentRefundPaid({
        adminUserId: admin.id,
        termId: term.id,
        studentProfileId: studentProfile.id,
        referenceNote: "DUP-REF",
        ipAddress: "127.0.0.1",
      })
    ).rejects.toThrow(/immutable/i);
  });

  it("enforces guest limits, menu-change warning + emergency window, and suspended student rejection", async () => {
    const { admin, studentUser, studentProfile } = await setupMessFixture();
    const t0 = istDateTimeToUtcDate("2026-12-10", 8 * 60); // 08:00 IST (Lunch is 12:30, guest cut-off 10:30)

    // Pre-book 3 guests -> OK, 4th guest -> rejected
    await prebookGuestsForStudent({
      userId: studentUser.id,
      mealDate: "2026-12-10",
      mealType: MealType.LUNCH,
      guestCount: 3,
      paymentMode: PaymentMode.UPI,
      ipAddress: "127.0.0.1",
      now: t0,
    });
    await expect(
      prebookGuestsForStudent({
        userId: studentUser.id,
        mealDate: "2026-12-10",
        mealType: MealType.LUNCH,
        guestCount: 1,
        paymentMode: PaymentMode.CASH,
        ipAddress: "127.0.0.1",
        now: t0,
      })
    ).rejects.toThrow(/Maximum of 3/i);

    // Student cancels lunch before cut-off, then admin edits lunch menu -> warns & opens emergency window
    await cancelMealsForStudent({
      userId: studentUser.id,
      dates: ["2026-12-10"],
      meals: [MealType.LUNCH],
      ipAddress: "127.0.0.1",
      now: t0,
    });

    const postCutoff = istDateTimeToUtcDate("2026-12-10", 9 * 60); // after 8:30 AM lunch cut-off
    const menuUpd = await upsertDailyMenu({
      adminUserId: admin.id,
      mealDate: "2026-12-10",
      mealType: MealType.LUNCH,
      dishes: ["Special Veg Biryani", "Raita"],
      ipAddress: "127.0.0.1",
      now: postCutoff,
    });
    expect(menuUpd.alreadyCancelledCount).toBe(1);
    expect(menuUpd.warning).toContain("1 student(s)");

    // Even after cut-off, student can un-cancel during emergency window
    const restored = await uncancelMealForStudent({
      userId: studentUser.id,
      mealDate: "2026-12-10",
      mealType: MealType.LUNCH,
      now: new Date(postCutoff.getTime() + 60_000),
    });
    expect(restored.refundPaise).toBe(0);

    // Issue QR pass, then suspend student -> scanner immediately returns SUSPENDED
    const qr = await issueOrGetStudentQrPass({
      userId: studentUser.id,
      mealDate: "2026-12-10",
      mealType: MealType.LUNCH,
      now: postCutoff,
    });
    await prisma.studentProfile.update({
      where: { id: studentProfile.id },
      data: { approvalStatus: ApprovalStatus.SUSPENDED, suspensionReason: "Disciplinary" },
    });

    const lunchTime = istDateTimeToUtcDate("2026-12-10", 13 * 60);
    const live = await generateRotatingQrToken(qr.pass.code, qr.pass.secret, lunchTime.getTime());
    const scanRes = await scanQrPass({
      adminUserId: admin.id,
      token: live.token,
      ipAddress: "127.0.0.1",
      now: lunchTime,
    });
    expect(scanRes.verdict).toBe("SUSPENDED");
  });
});
