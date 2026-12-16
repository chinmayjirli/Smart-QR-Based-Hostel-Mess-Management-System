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
import { TooManyRequestsError } from "@/lib/errors";
import { generateRotatingQrToken } from "@/lib/qr/totp";
import { encryptPhone, hashPassword, sha256Hex } from "@/lib/security/crypto";
import { ADMIN_SCAN_RATE_LIMIT, enforceAdminScanRateLimit } from "@/lib/security/rate-limit";
import { addIstDays, istDateTimeToUtcDate, toIstDateString } from "@/lib/time/ist";
import { userRepository } from "@/repositories/user.repository";
import { approvePendingStudent } from "@/services/approval.service";
import {
  demoResetTodayScans,
  getScannerSummary,
  issueOrGetStudentQrPass,
  scanQrPass,
} from "@/services/qr.service";

async function resetScannerTestDb() {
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

async function seedAdminAndApprovedStudent(suffix = "1") {
  const adminPasswordHash = await hashPassword("AdminPass123!");
  const admin = await prisma.user.create({
    data: {
      email: `scan-admin-${suffix}@example.edu`,
      name: "Scanner Admin",
      passwordHash: adminPasswordHash,
      role: Role.ADMIN,
      isActive: true,
      emailVerifiedAt: new Date(),
    },
  });

  const { user: studentUser, profile } = await userRepository.createStudentWithProfile({
    email: `scan-student-${suffix}@students.example.com`,
    name: `Student ${suffix}`,
    passwordHash: adminPasswordHash,
    usn: `1MS25CS00${suffix}`,
    roomNumber: `B-10${suffix}`,
    phoneEncrypted: encryptPhone("9876543210"),
    photoThumbPath: `students/0000000000000000000000000000000${suffix}/thumb.webp`,
    photoFullPath: `students/0000000000000000000000000000000${suffix}/full.webp`,
    consentAcceptedAt: new Date(),
  });

  const approvalNow = istDateTimeToUtcDate("2026-12-01", 9 * 60);
  await approvePendingStudent({
    adminUserId: admin.id,
    profileId: profile.id,
    planType: PlanType.MONTHLY,
    startDate: "2026-12-01",
    amountPaidPaise: 300000,
    paymentMode: PaymentMode.UPI,
    ipAddress: "127.0.0.1",
    now: approvalNow,
  });

  const freshProfile = await prisma.studentProfile.findUniqueOrThrow({ where: { id: profile.id } });
  return { admin, studentUser, profile: freshProfile };
}

describe("QR Scanner Real-PostgreSQL Integration", () => {
  beforeEach(async () => {
    await resetScannerTestDb();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("marks valid pass SERVED, enforces concurrency atomic single-serve, and writes immutable hashed scan_events", async () => {
    const { admin, studentUser, profile } = await seedAdminAndApprovedStudent("1");
    const mealDate = "2026-12-02";
    const lunchNow = istDateTimeToUtcDate(mealDate, 13 * 60);

    const issued = await issueOrGetStudentQrPass({
      userId: studentUser.id,
      mealDate,
      mealType: MealType.LUNCH,
      now: lunchNow,
    });
    const tok = await generateRotatingQrToken(
      issued.pass.code,
      issued.pass.secret,
      lunchNow.getTime()
    );

    // Concurrent scan attempt: strictly 1 VALID and 1 ALREADY_SERVED
    const [scanA, scanB] = await Promise.all([
      scanQrPass({
        adminUserId: admin.id,
        token: tok.token,
        ipAddress: "127.0.0.1",
        now: lunchNow,
      }),
      scanQrPass({
        adminUserId: admin.id,
        token: tok.token,
        ipAddress: "127.0.0.1",
        now: lunchNow,
      }),
    ]);

    const verdicts = [scanA.verdict, scanB.verdict].sort();
    expect(verdicts).toEqual(["ALREADY_SERVED", "VALID"]);

    const updatedPass = await prisma.qrPass.findUniqueOrThrow({ where: { id: issued.pass.id } });
    expect(updatedPass.status).toBe(QrPassStatus.SERVED);
    expect(updatedPass.servedById).toBe(admin.id);

    const events = await prisma.scanEvent.findMany({ orderBy: { createdAt: "asc" } });
    expect(events).toHaveLength(2);
    expect(events.map((e) => e.verdictCode).sort()).toEqual(["ALREADY_SERVED", "VALID"]);
    expect(events[0]!.tokenHash).toBe(sha256Hex(tok.token));
    expect(events[0]!.tokenHash).not.toContain(tok.token);
    expect(events[0]!.studentId).toBe(profile.id);

    // PostgreSQL BEFORE UPDATE OR DELETE trigger enforces insert-only scan_events
    await expect(
      prisma.$executeRawUnsafe(
        `UPDATE "scan_events" SET "verdict_code" = 'TAMPERED' WHERE "id" = $1`,
        events[0]!.id
      )
    ).rejects.toThrow(/scan_events is insert-only/i);

    await expect(
      prisma.$executeRawUnsafe(`DELETE FROM "scan_events" WHERE "id" = $1`, events[0]!.id)
    ).rejects.toThrow(/scan_events is insert-only/i);
  });

  it("never mutates qr_passes on rejections, leaks zero info on INVALID, and returns recent 20 + accurate counters", async () => {
    const { admin, studentUser } = await seedAdminAndApprovedStudent("2");
    const todayIst = toIstDateString();
    const lunchNow = istDateTimeToUtcDate(todayIst, 13 * 60);

    await prisma.mealSetting.create({
      data: {
        effectiveFrom: "2026-01-01",
        gateName: "South Wing Gate",
      },
    });

    await approvePendingStudent({
      adminUserId: admin.id,
      profileId: (await prisma.studentProfile.findFirstOrThrow()).id,
      planType: PlanType.MONTHLY,
      startDate: addIstDays(todayIst, -2),
      amountPaidPaise: 300000,
      paymentMode: PaymentMode.CASH,
      ipAddress: "127.0.0.1",
      now: lunchNow,
    }).catch(() => {
      // Already approved; extend subscription start/end directly for today's date
    });
    await prisma.subscription.updateMany({
      data: { startDate: addIstDays(todayIst, -2), endDate: addIstDays(todayIst, 20) },
    });

    const issued = await issueOrGetStudentQrPass({
      userId: studentUser.id,
      mealDate: todayIst,
      mealType: MealType.LUNCH,
      now: lunchNow,
    });

    // Forged INVALID token must leak NO student info and record null passId/studentId
    const forged = await scanQrPass({
      adminUserId: admin.id,
      token: `v1.${issued.pass.code}.999999.0000000000000000`,
      ipAddress: "127.0.0.1",
      now: lunchNow,
    });
    expect(forged.verdict).toBe("INVALID");
    expect(forged.student).toBeUndefined();

    // Expired screenshot token returns EXPIRED_CODE and leaves pass ISSUED
    const staleTok = await generateRotatingQrToken(
      issued.pass.code,
      issued.pass.secret,
      lunchNow.getTime() - 120_000
    );
    const expiredRes = await scanQrPass({
      adminUserId: admin.id,
      token: staleTok.token,
      ipAddress: "127.0.0.1",
      now: lunchNow,
    });
    expect(expiredRes.verdict).toBe("EXPIRED_CODE");
    const stillIssued = await prisma.qrPass.findUniqueOrThrow({ where: { id: issued.pass.id } });
    expect(stillIssued.status).toBe(QrPassStatus.ISSUED);

    // Generate 22 total scans (1 INVALID + 1 EXPIRED_CODE + 1 VALID + 19 ALREADY_SERVED) to verify 20-row cap
    const liveTok = await generateRotatingQrToken(
      issued.pass.code,
      issued.pass.secret,
      lunchNow.getTime()
    );
    const firstValid = await scanQrPass({
      adminUserId: admin.id,
      token: liveTok.token,
      ipAddress: "127.0.0.1",
      now: lunchNow,
    });
    expect(firstValid.verdict).toBe("VALID");
    expect(firstValid.gateName).toBe("South Wing Gate");

    for (let i = 0; i < 19; i++) {
      await scanQrPass({
        adminUserId: admin.id,
        token: liveTok.token,
        ipAddress: "127.0.0.1",
        now: new Date(lunchNow.getTime() + i * 10),
      });
    }

    const summary = await getScannerSummary(new Date(lunchNow.getTime() + 500));
    expect(summary.gateName).toBe("South Wing Gate");
    expect(summary.verifiedCount).toBe(1);
    expect(summary.rejectedCount).toBe(21);
    expect(summary.passRate).toBe(Math.round((1 / 22) * 100));
    expect(summary.recentScans).toHaveLength(20);
    expect(summary.successfulScans).toHaveLength(1);
    expect(summary.successfulScans[0]!.verdictCode).toBe("VALID");
    expect(summary.successfulScans[0]!.messId).toBeTruthy();

    const forgedEvent = await prisma.scanEvent.findFirstOrThrow({
      where: { verdictCode: "INVALID" },
    });
    expect(forgedEvent.passId).toBeNull();
    expect(forgedEvent.studentId).toBeNull();
  });

  it("gates demoMealOverride and demoResetTodayScans strictly on non-prod DEMO_MODE and enforces 120/min/admin rate limit", async () => {
    const prevDemo = process.env.DEMO_MODE;
    try {
      const { admin, studentUser } = await seedAdminAndApprovedStudent("3");
      const todayIst = toIstDateString();
      await prisma.subscription.updateMany({
        data: { startDate: addIstDays(todayIst, -2), endDate: addIstDays(todayIst, 20) },
      });

      const earlyNow = istDateTimeToUtcDate(todayIst, 10 * 60); // Outside LUNCH (12:30-15:00)
      const issued = await issueOrGetStudentQrPass({
        userId: studentUser.id,
        mealDate: todayIst,
        mealType: MealType.LUNCH,
        now: earlyNow,
      });
      const tok = await generateRotatingQrToken(
        issued.pass.code,
        issued.pass.secret,
        earlyNow.getTime()
      );

      // DEMO_MODE=false: demoMealOverride is ignored and strict TOO_EARLY applies
      process.env.DEMO_MODE = "false";
      const ignoredDemo = await scanQrPass({
        adminUserId: admin.id,
        token: tok.token,
        demoMealOverride: MealType.LUNCH,
        ipAddress: "127.0.0.1",
        now: earlyNow,
      });
      expect(ignoredDemo.verdict).toBe("TOO_EARLY");

      // DEMO_MODE=true: demoMealOverride permits serving outside hours & reset returns pass to ISSUED
      process.env.DEMO_MODE = "true";
      const demoValid = await scanQrPass({
        adminUserId: admin.id,
        token: tok.token,
        demoMealOverride: MealType.LUNCH,
        ipAddress: "127.0.0.1",
        now: new Date(earlyNow.getTime() + 100),
      });
      expect(demoValid.verdict).toBe("VALID");

      const resetRes = await demoResetTodayScans({
        adminUserId: admin.id,
        mealType: MealType.LUNCH,
        ipAddress: "127.0.0.1",
        now: new Date(earlyNow.getTime() + 200),
      });
      expect(resetRes.resetPassesCount).toBe(1);

      const passAfterReset = await prisma.qrPass.findUniqueOrThrow({
        where: { id: issued.pass.id },
      });
      expect(passAfterReset.status).toBe(QrPassStatus.ISSUED);

      const summaryAfterReset = await getScannerSummary(new Date(earlyNow.getTime() + 300));
      expect(summaryAfterReset.verifiedCount).toBe(0);

      // Enforce 120 scans per minute per admin on real rate_limits table
      for (let i = 0; i < ADMIN_SCAN_RATE_LIMIT; i++) {
        await enforceAdminScanRateLimit(admin.id, earlyNow);
      }
      await expect(enforceAdminScanRateLimit(admin.id, earlyNow)).rejects.toThrow(
        TooManyRequestsError
      );
    } finally {
      if (prevDemo === undefined) {
        delete process.env.DEMO_MODE;
      } else {
        process.env.DEMO_MODE = prevDemo;
      }
    }
  });

  it("rejects wrong meal category, wrong date (including under DEMO_MODE override), ineligible/suspended students, and enforces atomic guest single-serve", async () => {
    const prevDemo = process.env.DEMO_MODE;
    try {
      const { admin, studentUser, profile } = await seedAdminAndApprovedStudent("4");
      const todayIst = toIstDateString();
      const yesterdayIst = addIstDays(todayIst, -1);
      await prisma.subscription.updateMany({
        data: { startDate: addIstDays(todayIst, -5), endDate: addIstDays(todayIst, 20) },
      });

      const lunchNow = istDateTimeToUtcDate(todayIst, 13 * 60);

      // 1. Breakfast pass scanned during LUNCH -> OUTSIDE_WINDOW (wrong meal category)
      const breakfastTime = istDateTimeToUtcDate(todayIst, 8 * 60);
      const breakfastPass = await issueOrGetStudentQrPass({
        userId: studentUser.id,
        mealDate: todayIst,
        mealType: MealType.BREAKFAST,
        now: breakfastTime,
      });
      const breakfastTok = await generateRotatingQrToken(
        breakfastPass.pass.code,
        breakfastPass.pass.secret,
        lunchNow.getTime()
      );
      process.env.DEMO_MODE = "false";
      const wrongMealRes = await scanQrPass({
        adminUserId: admin.id,
        token: breakfastTok.token,
        ipAddress: "127.0.0.1",
        now: lunchNow,
      });
      expect(wrongMealRes.verdict).toBe("OUTSIDE_WINDOW");

      // 2. Yesterday pass scanned today even with DEMO_MODE LUNCH override -> OUTSIDE_WINDOW (wrong date)
      const yesterdayLunchTime = istDateTimeToUtcDate(yesterdayIst, 13 * 60);
      const yesterdayPass = await issueOrGetStudentQrPass({
        userId: studentUser.id,
        mealDate: yesterdayIst,
        mealType: MealType.LUNCH,
        now: yesterdayLunchTime,
      });
      const yesterdayTok = await generateRotatingQrToken(
        yesterdayPass.pass.code,
        yesterdayPass.pass.secret,
        lunchNow.getTime()
      );
      process.env.DEMO_MODE = "true";
      const wrongDateRes = await scanQrPass({
        adminUserId: admin.id,
        token: yesterdayTok.token,
        demoMealOverride: MealType.LUNCH,
        ipAddress: "127.0.0.1",
        now: lunchNow,
      });
      expect(wrongDateRes.verdict).toBe("OUTSIDE_WINDOW");

      // 3. Today LUNCH pass for SUSPENDED student -> SUSPENDED
      const todayLunchPass = await issueOrGetStudentQrPass({
        userId: studentUser.id,
        mealDate: todayIst,
        mealType: MealType.LUNCH,
        now: lunchNow,
      });
      const todayLunchTok = await generateRotatingQrToken(
        todayLunchPass.pass.code,
        todayLunchPass.pass.secret,
        lunchNow.getTime()
      );
      await prisma.studentProfile.update({
        where: { id: profile.id },
        data: { approvalStatus: ApprovalStatus.SUSPENDED },
      });
      const suspendedRes = await scanQrPass({
        adminUserId: admin.id,
        token: todayLunchTok.token,
        ipAddress: "127.0.0.1",
        now: lunchNow,
      });
      expect(suspendedRes.verdict).toBe("SUSPENDED");

      // Re-approve student so guest pass test runs cleanly; confirm zero valid scans yet
      await prisma.studentProfile.update({
        where: { id: profile.id },
        data: { approvalStatus: ApprovalStatus.APPROVED },
      });
      const summaryBefore = await getScannerSummary(lunchNow);
      expect(summaryBefore.successfulScans).toHaveLength(0);

      // 4. Atomic concurrent guest pass single-serve
      const guestCode = "GUESTPASS01";
      const guestSecret = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";
      await prisma.guest.create({
        data: {
          hostStudentId: profile.id,
          mealDate: todayIst,
          mealType: MealType.LUNCH,
          guestCount: 1,
          amountPaise: 6000,
          paymentMode: PaymentMode.UPI,
          isWalkIn: false,
          qrCodes: [guestCode],
          qrSecret: guestSecret,
          servedCount: 0,
          recordedById: admin.id,
        },
      });
      const guestTok = await generateRotatingQrToken(guestCode, guestSecret, lunchNow.getTime());
      const [gA, gB] = await Promise.all([
        scanQrPass({
          adminUserId: admin.id,
          token: guestTok.token,
          ipAddress: "127.0.0.1",
          now: lunchNow,
        }),
        scanQrPass({
          adminUserId: admin.id,
          token: guestTok.token,
          ipAddress: "127.0.0.1",
          now: lunchNow,
        }),
      ]);
      expect([gA.verdict, gB.verdict].sort()).toEqual(["ALREADY_SERVED", "VALID"]);

      const summaryAfter = await getScannerSummary(new Date(lunchNow.getTime() + 100));
      expect(summaryAfter.successfulScans).toHaveLength(1);
      expect(summaryAfter.successfulScans[0]!.verdictCode).toBe("VALID");
    } finally {
      if (prevDemo === undefined) {
        delete process.env.DEMO_MODE;
      } else {
        process.env.DEMO_MODE = prevDemo;
      }
    }
  });
});
