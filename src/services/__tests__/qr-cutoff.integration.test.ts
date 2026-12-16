import {
  ApprovalStatus,
  MealType,
  PaymentMode,
  PlanType,
  QrPassStatus,
  Role,
} from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db/prisma";
import { BadRequestError, ForbiddenError } from "@/lib/errors";
import { generateRotatingQrToken } from "@/lib/qr/totp";
import { encryptPhone, hashPassword } from "@/lib/security/crypto";
import { addIstDays, istDateTimeToUtcDate } from "@/lib/time/ist";
import { userRepository } from "@/repositories/user.repository";
import { approvePendingStudent } from "@/services/approval.service";
import { cancelMealsForStudent, closeMealForAll } from "@/services/cancellation.service";
import {
  getStudentDailyQrAvailability,
  issueOrGetStudentQrPass,
  scanQrPass,
} from "@/services/qr.service";

async function resetQrCutoffDb() {
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      "scan_events",
      "rate_limits",
      "cancellations",
      "meal_snapshots",
      "qr_passes",
      "guests",
      "subscriptions",
      "student_profiles",
      "plans",
      "menu_items",
      "meal_settings",
      "audit_log",
      "users"
    RESTART IDENTITY CASCADE;
  `);

  await prisma.plan.create({
    data: {
      type: PlanType.MONTHLY,
      name: "Monthly Mess Plan",
      feePaise: 300000,
      durationDays: 30,
      graceDays: 5,
      isActive: true,
    },
  });
}

async function seedFixture(cutoffMinutesBefore = 240) {
  const pwHash = await hashPassword("Pass1234!");
  const admin = await prisma.user.create({
    data: {
      email: "cutoff-admin@example.edu",
      name: "Cutoff Admin",
      passwordHash: pwHash,
      role: Role.ADMIN,
      isActive: true,
      emailVerifiedAt: new Date(),
    },
  });

  await prisma.mealSetting.create({
    data: {
      effectiveFrom: "2026-01-01",
      breakfastStartMin: 450, // 07:30 IST -> default cutoff 03:30 IST
      breakfastEndMin: 630, // 10:30 IST
      lunchStartMin: 750, // 12:30 IST -> default cutoff 08:30 IST
      lunchEndMin: 900, // 15:00 IST
      dinnerStartMin: 1200, // 20:00 IST -> default cutoff 16:00 IST
      dinnerEndMin: 1290, // 21:30 IST
      cutoffMinutesBefore,
      guestCutoffMinutesBefore: 120,
      maxGuestsPerHostPerMeal: 3,
      refundValuePaise: 4000,
      guestMealFeePaise: 6000,
      createdById: admin.id,
    },
  });

  const { user: studentUser, profile } = await userRepository.createStudentWithProfile({
    email: "cutoff.student@students.example.com",
    name: "Cutoff Student",
    passwordHash: pwHash,
    usn: "2BA25CS101",
    roomNumber: "A-101",
    phoneEncrypted: encryptPhone("9000000101"),
    photoThumbPath: "students/00000000000000000000000000000101/thumb.webp",
    photoFullPath: "students/00000000000000000000000000000101/full.webp",
    consentAcceptedAt: new Date(),
  });

  await approvePendingStudent({
    adminUserId: admin.id,
    profileId: profile.id,
    planType: PlanType.MONTHLY,
    startDate: "2026-12-01",
    amountPaidPaise: 300000,
    paymentMode: PaymentMode.UPI,
    ipAddress: "127.0.0.1",
    now: istDateTimeToUtcDate("2026-12-01", 8 * 60),
  });

  return { admin, studentUser, profile };
}

describe("Cutoff-Based Unique QR Pass Generation (Real PostgreSQL)", () => {
  beforeEach(async () => {
    await resetQrCutoffDb();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("enforces Breakfast, Lunch, and Dinner cutoffs independently (even in DEMO_MODE=true)", async () => {
    const prevDemo = process.env.DEMO_MODE;
    process.env.DEMO_MODE = "true";
    try {
      const { studentUser, profile } = await seedFixture();
      const mealDate = "2026-12-10";

      // 1. Before Breakfast cutoff (03:00 IST < 03:30 IST): Breakfast, Lunch, Dinner all blocked
      const beforeBreakfast = istDateTimeToUtcDate(mealDate, 3 * 60);
      await expect(
        issueOrGetStudentQrPass({
          userId: studentUser.id,
          mealDate,
          mealType: MealType.BREAKFAST,
          now: beforeBreakfast,
        })
      ).rejects.toMatchObject({ code: "BEFORE_CUTOFF", statusCode: 400 });

      expect(await prisma.qrPass.count({ where: { studentId: profile.id } })).toBe(0);

      const availEarly = await getStudentDailyQrAvailability({
        userId: studentUser.id,
        mealDate,
        now: beforeBreakfast,
      });
      expect(availEarly.meals.map((m) => m.availabilityStatus)).toEqual([
        "BEFORE_CUTOFF",
        "BEFORE_CUTOFF",
        "BEFORE_CUTOFF",
      ]);

      // 2 & 3. After Breakfast cutoff (08:00 IST >= 03:30 IST) but BEFORE Lunch cutoff (08:30 IST):
      // Breakfast is READY/issued, Lunch & Dinner remain BEFORE_CUTOFF
      const afterBreakfastBeforeLunch = istDateTimeToUtcDate(mealDate, 8 * 60);
      const breakfastPass = await issueOrGetStudentQrPass({
        userId: studentUser.id,
        mealDate,
        mealType: MealType.BREAKFAST,
        now: afterBreakfastBeforeLunch,
      });
      expect(breakfastPass.pass.status).toBe(QrPassStatus.ISSUED);

      await expect(
        issueOrGetStudentQrPass({
          userId: studentUser.id,
          mealDate,
          mealType: MealType.LUNCH,
          now: afterBreakfastBeforeLunch,
        })
      ).rejects.toThrow(BadRequestError);

      const availMidMorning = await getStudentDailyQrAvailability({
        userId: studentUser.id,
        mealDate,
        now: afterBreakfastBeforeLunch,
      });
      expect(availMidMorning.meals.map((m) => m.availabilityStatus)).toEqual([
        "READY",
        "BEFORE_CUTOFF",
        "BEFORE_CUTOFF",
      ]);

      // 4 & 5. After Lunch cutoff (12:40 IST >= 08:30 IST) but BEFORE Dinner cutoff (16:00 IST):
      // Lunch is READY/issued, Dinner still BEFORE_CUTOFF
      const afterLunchBeforeDinner = istDateTimeToUtcDate(mealDate, 12 * 60 + 40);
      const lunchPass = await issueOrGetStudentQrPass({
        userId: studentUser.id,
        mealDate,
        mealType: MealType.LUNCH,
        now: afterLunchBeforeDinner,
      });
      expect(lunchPass.pass.status).toBe(QrPassStatus.ISSUED);
      expect(lunchPass.pass.id).not.toBe(breakfastPass.pass.id);

      await expect(
        issueOrGetStudentQrPass({
          userId: studentUser.id,
          mealDate,
          mealType: MealType.DINNER,
          now: afterLunchBeforeDinner,
        })
      ).rejects.toMatchObject({ code: "BEFORE_CUTOFF" });

      const availAfternoon = await getStudentDailyQrAvailability({
        userId: studentUser.id,
        mealDate,
        now: afterLunchBeforeDinner,
      });
      expect(availAfternoon.meals.map((m) => m.availabilityStatus)).toEqual([
        "WINDOW_ENDED",
        "READY",
        "BEFORE_CUTOFF",
      ]);

      // 6. After Dinner cutoff (16:05 IST >= 16:00 IST): Dinner becomes READY/issued
      const afterDinnerCutoff = istDateTimeToUtcDate(mealDate, 16 * 60 + 5);
      const dinnerPass = await issueOrGetStudentQrPass({
        userId: studentUser.id,
        mealDate,
        mealType: MealType.DINNER,
        now: afterDinnerCutoff,
      });
      expect(dinnerPass.pass.status).toBe(QrPassStatus.ISSUED);
      expect(dinnerPass.pass.code).not.toBe(lunchPass.pass.code);
    } finally {
      if (prevDemo === undefined) delete process.env.DEMO_MODE;
      else process.env.DEMO_MODE = prevDemo;
    }
  });

  it("issues distinct passes per date/meal while returning the exact same active pass for repeated/concurrent requests", async () => {
    const { studentUser, profile } = await seedFixture();
    const day1 = "2026-12-10";
    const day2 = "2026-12-11";

    const t1 = istDateTimeToUtcDate(day1, 13 * 60);
    const t2 = istDateTimeToUtcDate(day2, 13 * 60);

    const [rep1, rep2, rep3] = await Promise.all([
      issueOrGetStudentQrPass({ userId: studentUser.id, mealDate: day1, mealType: MealType.LUNCH, now: t1 }),
      issueOrGetStudentQrPass({ userId: studentUser.id, mealDate: day1, mealType: MealType.LUNCH, now: t1 }),
      issueOrGetStudentQrPass({
        userId: studentUser.id,
        mealDate: day1,
        mealType: MealType.LUNCH,
        now: new Date(t1.getTime() + 5000),
      }),
    ]);

    expect(rep1.pass.id).toBe(rep2.pass.id);
    expect(rep1.pass.id).toBe(rep3.pass.id);
    expect(rep1.pass.code).toBe(rep2.pass.code);
    expect(rep1.pass.secret).toBe(rep2.pass.secret);

    const day2Lunch = await issueOrGetStudentQrPass({
      userId: studentUser.id,
      mealDate: day2,
      mealType: MealType.LUNCH,
      now: t2,
    });
    expect(day2Lunch.pass.id).not.toBe(rep1.pass.id);
    expect(day2Lunch.pass.code).not.toBe(rep1.pass.code);

    const dbCount = await prisma.qrPass.count({ where: { studentId: profile.id } });
    expect(dbCount).toBe(2);
  });

  it("blocks ineligible students (pending, rejected, suspended, expired, cancelled, closed meal) from obtaining usable passes", async () => {
    const { admin, studentUser, profile } = await seedFixture();
    const mealDate = "2026-12-10";
    const lunchTime = istDateTimeToUtcDate(mealDate, 13 * 60);

    // Pending student
    const pwHash = await hashPassword("Pass1234!");
    const pending = await userRepository.createStudentWithProfile({
      email: "pending.qr@students.example.com",
      name: "Pending Student",
      passwordHash: pwHash,
      usn: "2BA25CS102",
      roomNumber: "A-102",
      phoneEncrypted: encryptPhone("9000000102"),
      photoThumbPath: "students/p/thumb.webp",
      photoFullPath: "students/p/full.webp",
      consentAcceptedAt: new Date(),
    });
    await expect(
      issueOrGetStudentQrPass({ userId: pending.user.id, mealDate, mealType: MealType.LUNCH, now: lunchTime })
    ).rejects.toThrow(ForbiddenError);

    // Rejected student
    await prisma.studentProfile.update({
      where: { id: pending.profile.id },
      data: { approvalStatus: ApprovalStatus.REJECTED, rejectionReason: "Fee pending" },
    });
    await expect(
      issueOrGetStudentQrPass({ userId: pending.user.id, mealDate, mealType: MealType.LUNCH, now: lunchTime })
    ).rejects.toThrow(ForbiddenError);

    // Cancelled meal
    await cancelMealsForStudent({
      userId: studentUser.id,
      dates: [mealDate],
      meals: [MealType.LUNCH],
      ipAddress: "127.0.0.1",
      now: istDateTimeToUtcDate(mealDate, 6 * 60),
    });
    await expect(
      issueOrGetStudentQrPass({ userId: studentUser.id, mealDate, mealType: MealType.LUNCH, now: lunchTime })
    ).rejects.toThrow(/cancelled/i);

    // Admin-closed meal
    await closeMealForAll({
      adminUserId: admin.id,
      mealDate,
      mealType: MealType.DINNER,
      reason: "Maintenance",
      ipAddress: "127.0.0.1",
      now: istDateTimeToUtcDate(mealDate, 12 * 60),
    });
    const dinnerAfterCutoff = istDateTimeToUtcDate(mealDate, 17 * 60);
    await expect(
      issueOrGetStudentQrPass({
        userId: studentUser.id,
        mealDate,
        mealType: MealType.DINNER,
        now: dinnerAfterCutoff,
      })
    ).rejects.toThrow(/closed/i);

    // Post-grace expired subscription (2026-12-01 + 29d end = 2026-12-30, grace 5d -> 2027-01-05 expired)
    const expiredDate = addIstDays("2026-12-30", 6);
    await expect(
      issueOrGetStudentQrPass({
        userId: studentUser.id,
        mealDate: expiredDate,
        mealType: MealType.LUNCH,
        now: istDateTimeToUtcDate(expiredDate, 13 * 60),
      })
    ).rejects.toThrow(ForbiddenError);

    // Suspended student
    await prisma.studentProfile.update({
      where: { id: profile.id },
      data: { approvalStatus: ApprovalStatus.SUSPENDED, suspensionReason: "Disciplinary" },
    });
    await expect(
      issueOrGetStudentQrPass({ userId: studentUser.id, mealDate, mealType: MealType.BREAKFAST, now: lunchTime })
    ).rejects.toThrow(ForbiddenError);
  });

  it("verifies cutoff eligibility, meal/date match, and rejects duplicate redemption on Admin scanner", async () => {
    const { admin, studentUser, profile } = await seedFixture();
    const mealDate = "2026-12-10";

    // Pre-existing DB row inserted early (simulating tampered/stale pass) must STILL be rejected by scanner before cutoff
    const earlyPass = await prisma.qrPass.create({
      data: {
        studentId: profile.id,
        mealDate,
        mealType: MealType.DINNER,
        code: "early-dinner-code",
        secret: "early-dinner-secret",
        status: QrPassStatus.ISSUED,
      },
    });
    const beforeDinnerCutoff = istDateTimeToUtcDate(mealDate, 15 * 60 + 30); // 15:30 IST < 16:00 IST cutoff
    const earlyTok = await generateRotatingQrToken(
      earlyPass.code,
      earlyPass.secret,
      beforeDinnerCutoff.getTime()
    );
    const earlyScan = await scanQrPass({
      adminUserId: admin.id,
      token: earlyTok.token,
      ipAddress: "127.0.0.1",
      now: beforeDinnerCutoff,
    });
    expect(earlyScan.verdict).toBe("TOO_EARLY");

    // Valid post-cutoff Lunch scan succeeds once and duplicate redemption returns ALREADY_SERVED
    const lunchNow = istDateTimeToUtcDate(mealDate, 13 * 60);
    const lunchPass = await issueOrGetStudentQrPass({
      userId: studentUser.id,
      mealDate,
      mealType: MealType.LUNCH,
      now: lunchNow,
    });
    const lunchTok = await generateRotatingQrToken(
      lunchPass.pass.code,
      lunchPass.pass.secret,
      lunchNow.getTime()
    );

    const first = await scanQrPass({
      adminUserId: admin.id,
      token: lunchTok.token,
      ipAddress: "127.0.0.1",
      now: lunchNow,
    });
    expect(first.verdict).toBe("VALID");
    expect(first.mealType).toBe(MealType.LUNCH);
    expect(first.mealDate).toBe(mealDate);

    const duplicate = await scanQrPass({
      adminUserId: admin.id,
      token: lunchTok.token,
      ipAddress: "127.0.0.1",
      now: new Date(lunchNow.getTime() + 1000),
    });
    expect(duplicate.verdict).toBe("ALREADY_SERVED");
  });

  it("handles IST timezone and midnight boundary transitions accurately", async () => {
    // UTC 2026-12-10T20:00:00.000Z === 2026-12-11 01:30:00 IST (same UTC date Dec 10, next IST date Dec 11!)
    const { admin, studentUser } = await seedFixture(240);
    const ist0130 = new Date("2026-12-10T20:00:00.000Z"); // 2026-12-11 01:30 IST
    const avail = await getStudentDailyQrAvailability({ userId: studentUser.id, now: ist0130 });
    expect(avail.todayIst).toBe("2026-12-11");
    expect(avail.mealDate).toBe("2026-12-11");
    expect(avail.meals[0]?.availabilityStatus).toBe("BEFORE_CUTOFF");

    // Exact 03:29:59 IST rejects; exact 03:30:00 IST (210 min) passes
    const oneSecBefore = new Date(istDateTimeToUtcDate("2026-12-11", 210).getTime() - 1000);
    await expect(
      issueOrGetStudentQrPass({
        userId: studentUser.id,
        mealDate: "2026-12-11",
        mealType: MealType.BREAKFAST,
        now: oneSecBefore,
      })
    ).rejects.toMatchObject({ code: "BEFORE_CUTOFF" });

    const exactCutoff = istDateTimeToUtcDate("2026-12-11", 210);
    const issuedAtCutoff = await issueOrGetStudentQrPass({
      userId: studentUser.id,
      mealDate: "2026-12-11",
      mealType: MealType.BREAKFAST,
      now: exactCutoff,
    });
    expect(issuedAtCutoff.pass.status).toBe(QrPassStatus.ISSUED);

    // Previous day's Dinner pass scanned at 00:05 IST (post-midnight) is rejected as OUTSIDE_WINDOW
    const dec10Dinner = await issueOrGetStudentQrPass({
      userId: studentUser.id,
      mealDate: "2026-12-10",
      mealType: MealType.DINNER,
      now: istDateTimeToUtcDate("2026-12-10", 20 * 60),
    });
    const postMidnight = istDateTimeToUtcDate("2026-12-11", 5);
    const tok = await generateRotatingQrToken(
      dec10Dinner.pass.code,
      dec10Dinner.pass.secret,
      postMidnight.getTime()
    );
    const postMidnightScan = await scanQrPass({
      adminUserId: admin.id,
      token: tok.token,
      ipAddress: "127.0.0.1",
      now: postMidnight,
    });
    expect(postMidnightScan.verdict).toBe("OUTSIDE_WINDOW");

    // Cutoff crossing midnight backwards: cutoffMinutesBefore = 600 (10h before 07:30 IST = 21:30 IST previous day)
    await prisma.mealSetting.updateMany({ data: { cutoffMinutesBefore: 600 } });
    const prevNight2129 = istDateTimeToUtcDate("2026-12-11", 21 * 60 + 29);
    await expect(
      issueOrGetStudentQrPass({
        userId: studentUser.id,
        mealDate: "2026-12-12",
        mealType: MealType.BREAKFAST,
        now: prevNight2129,
      })
    ).rejects.toMatchObject({ code: "BEFORE_CUTOFF" });

    const prevNight2130 = istDateTimeToUtcDate("2026-12-11", 21 * 60 + 30);
    const crossMidnightPass = await issueOrGetStudentQrPass({
      userId: studentUser.id,
      mealDate: "2026-12-12",
      mealType: MealType.BREAKFAST,
      now: prevNight2130,
    });
    expect(crossMidnightPass.pass.status).toBe(QrPassStatus.ISSUED);
  });
});
