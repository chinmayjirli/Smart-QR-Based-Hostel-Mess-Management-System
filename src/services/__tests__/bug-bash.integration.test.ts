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
import { generateRotatingQrToken } from "@/lib/qr/totp";
import {
  createReportCsvStream,
  createReportExcelBuffer,
  createReportPdfBuffer,
} from "@/lib/reports/export";
import { encryptPhone, hashPassword } from "@/lib/security/crypto";
import { addIstDays, istDateTimeToUtcDate } from "@/lib/time/ist";
import { userRepository } from "@/repositories/user.repository";
import {
  APPROXIMATE_DISCLAIMER,
  getOrGenerateScaledIngredients,
} from "@/services/ai-helper.service";
import { approvePendingStudent } from "@/services/approval.service";
import { cancelMealsForStudent, uncancelMealForStudent } from "@/services/cancellation.service";
import { getResolvedMenuForRange } from "@/services/menu.service";
import {
  issueOrGetStudentQrPass,
  manualLookupAndServeByMessId,
  scanQrPass,
} from "@/services/qr.service";
import { generateReport } from "@/services/report.service";

async function resetBugBashDb() {
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      "recipes_cache",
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

async function seedAdminAndStudent() {
  const passwordHash = await hashPassword("BugBash!123");
  const admin = await prisma.user.create({
    data: {
      email: "admin-bb@test.edu",
      name: "Admin BB",
      passwordHash,
      role: Role.ADMIN,
      isActive: true,
      emailVerifiedAt: new Date(),
    },
  });

  await prisma.plan.create({
    data: {
      name: "Monthly Veg Plan",
      type: PlanType.MONTHLY,
      durationDays: 30,
      graceDays: 5,
      feePaise: 300000,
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
      createdById: admin.id,
    },
  });

  const { user: studentUser, profile } = await userRepository.createStudentWithProfile({
    email: "student-bb@test.edu",
    name: "Student BB",
    passwordHash,
    usn: "1MS23CS900",
    roomNumber: "C-101",
    phoneEncrypted: encryptPhone("9876543210"),
    photoThumbPath: "students/00000000000000000000000000000002/thumb.webp",
    photoFullPath: "students/00000000000000000000000000000002/full.webp",
    consentAcceptedAt: new Date(),
  });

  return { admin, studentUser, profile };
}

describe("Phase 4 Bug Bash Real-PostgreSQL Scenarios", () => {
  beforeEach(async () => {
    await resetBugBashDb();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("rejects QR screenshot replay past rotation+grace (>35s), too early, outside window, cancelled, revoked, expired, and suspended states", async () => {
    const { admin, studentUser, profile } = await seedAdminAndStudent();
    const mealDate = "2026-12-10";

    await approvePendingStudent({
      adminUserId: admin.id,
      profileId: profile.id,
      planType: PlanType.MONTHLY,
      startDate: "2026-12-01",
      amountPaidPaise: 300000,
      paymentMode: PaymentMode.UPI,
      ipAddress: "127.0.0.1",
    });

    // Issue QR pass at 11:00 IST (post-08:30 lunch cutoff)
    const afterCutoff = istDateTimeToUtcDate(mealDate, 11 * 60);
    const issued = await issueOrGetStudentQrPass({
      userId: studentUser.id,
      mealDate,
      mealType: MealType.LUNCH,
      now: afterCutoff,
    });

    // 1. Screenshot replay after 36+ seconds from boundary inside lunch window
    const tBoundary =
      Math.floor(istDateTimeToUtcDate(mealDate, 12 * 60 + 40).getTime() / 30000) * 30000;
    const oldScreenshot = await generateRotatingQrToken(
      issued.pass.code,
      issued.pass.secret,
      tBoundary
    );
    const replayScan = await scanQrPass({
      adminUserId: admin.id,
      token: oldScreenshot.token,
      ipAddress: "127.0.0.1",
      now: new Date(tBoundary + 36 * 1000),
    });
    expect(replayScan.verdict).toBe("EXPIRED_CODE");
    expect(replayScan.message).toMatch(/Expired QR code/i);

    // 2. Scan TOO_EARLY (5 min before lunch window starts at 12:30)
    const tooEarlyNow = istDateTimeToUtcDate(mealDate, 12 * 60 + 25);
    const tooEarlyTok = await generateRotatingQrToken(
      issued.pass.code,
      issued.pass.secret,
      tooEarlyNow.getTime()
    );
    const tooEarlyScan = await scanQrPass({
      adminUserId: admin.id,
      token: tooEarlyTok.token,
      ipAddress: "127.0.0.1",
      now: tooEarlyNow,
    });
    expect(tooEarlyScan.verdict).toBe("TOO_EARLY");

    // 3. Scan OUTSIDE_WINDOW (5 min after lunch window ends at 15:00)
    const outsideNow = istDateTimeToUtcDate(mealDate, 15 * 60 + 5);
    const outsideTok = await generateRotatingQrToken(
      issued.pass.code,
      issued.pass.secret,
      outsideNow.getTime()
    );
    const outsideScan = await scanQrPass({
      adminUserId: admin.id,
      token: outsideTok.token,
      ipAddress: "127.0.0.1",
      now: outsideNow,
    });
    expect(outsideScan.verdict).toBe("OUTSIDE_WINDOW");

    // 4. REVOKED pass check (via scan + manual lookup)
    await prisma.qrPass.update({
      where: { id: issued.pass.id },
      data: { status: QrPassStatus.REVOKED },
    });
    const inWindowNow = istDateTimeToUtcDate(mealDate, 13 * 60);
    const revTok = await generateRotatingQrToken(
      issued.pass.code,
      issued.pass.secret,
      inWindowNow.getTime()
    );
    const revScan = await scanQrPass({
      adminUserId: admin.id,
      token: revTok.token,
      ipAddress: "127.0.0.1",
      now: inWindowNow,
    });
    expect(revScan.verdict).toBe("REVOKED");

    const manualRev = await manualLookupAndServeByMessId({
      adminUserId: admin.id,
      messId: "MESS-0001",
      mealDate,
      mealType: MealType.LUNCH,
      action: "LOOKUP",
      ipAddress: "127.0.0.1",
      now: inWindowNow,
    });
    expect(manualRev.verdict).toBe("REVOKED");

    // 5. CANCELLED verdict
    await prisma.qrPass.update({
      where: { id: issued.pass.id },
      data: { status: QrPassStatus.ISSUED },
    });
    await prisma.cancellation.create({
      data: {
        studentId: profile.id,
        mealDate,
        mealType: MealType.LUNCH,
        status: "CANCELLED",
        refundPaise: 4000,
        cancelledAt: new Date(),
      },
    });
    const cancelledScan = await scanQrPass({
      adminUserId: admin.id,
      token: revTok.token,
      ipAddress: "127.0.0.1",
      now: inWindowNow,
    });
    expect(cancelledScan.verdict).toBe("CANCELLED");

    // 6. PLAN_EXPIRED verdict
    await prisma.cancellation.deleteMany({ where: { studentId: profile.id } });
    const expiredDate = "2027-02-01";
    const expiredNow = istDateTimeToUtcDate(expiredDate, 13 * 60);
    await prisma.qrPass.update({
      where: { id: issued.pass.id },
      data: { mealDate: expiredDate },
    });
    const expTok = await generateRotatingQrToken(
      issued.pass.code,
      issued.pass.secret,
      expiredNow.getTime()
    );
    const expScan = await scanQrPass({
      adminUserId: admin.id,
      token: expTok.token,
      ipAddress: "127.0.0.1",
      now: expiredNow,
    });
    expect(expScan.verdict).toBe("PLAN_EXPIRED");

    // 7. SUSPENDED verdict
    await prisma.studentProfile.update({
      where: { id: profile.id },
      data: { approvalStatus: ApprovalStatus.SUSPENDED, suspensionReason: "Misconduct" },
    });
    const suspScan = await scanQrPass({
      adminUserId: admin.id,
      token: revTok.token,
      ipAddress: "127.0.0.1",
      now: inWindowNow,
    });
    expect(suspScan.verdict).toBe("SUSPENDED");
  });

  it("handles plan ending mid-day, grace-period access, post-cutoff approval, and un-cancel restoring QR passes", async () => {
    const { admin, studentUser, profile } = await seedAdminAndStudent();

    // Approve at 11:00 AM IST on 2026-12-01 (AFTER 08:30 Lunch cut-off)
    const approvalNow = istDateTimeToUtcDate("2026-12-01", 11 * 60);
    await approvePendingStudent({
      adminUserId: admin.id,
      profileId: profile.id,
      planType: PlanType.MONTHLY,
      startDate: "2026-12-01",
      amountPaidPaise: 300000,
      paymentMode: PaymentMode.CASH,
      ipAddress: "127.0.0.1",
      now: approvalNow,
    });

    // Student approved after Lunch cut-off can get Lunch QR on 2026-12-01
    const sameDayLunchPass = await issueOrGetStudentQrPass({
      userId: studentUser.id,
      mealDate: "2026-12-01",
      mealType: MealType.LUNCH,
      now: approvalNow,
    });
    expect(sameDayLunchPass.pass.status).toBe(QrPassStatus.ISSUED);

    // Inclusive endDate = 2026-12-30: student stays valid even at Dinner (not cut off mid-day)
    const endDinnerPass = await issueOrGetStudentQrPass({
      userId: studentUser.id,
      mealDate: "2026-12-30",
      mealType: MealType.DINNER,
      now: istDateTimeToUtcDate("2026-12-30", 19 * 60),
    });
    expect(endDinnerPass.pass.status).toBe(QrPassStatus.ISSUED);

    // Grace day (+2 days = 2027-01-01): still allowed to view & eat
    const graceDate = addIstDays("2026-12-30", 2);
    const graceLunchPass = await issueOrGetStudentQrPass({
      userId: studentUser.id,
      mealDate: graceDate,
      mealType: MealType.LUNCH,
      now: istDateTimeToUtcDate(graceDate, 12 * 60 + 35),
    });
    expect(graceLunchPass.pass.status).toBe(QrPassStatus.ISSUED);

    // Post-grace (+6 days = 2027-01-05): forbidden
    const postGraceDate = addIstDays("2026-12-30", 6);
    await expect(
      issueOrGetStudentQrPass({
        userId: studentUser.id,
        mealDate: postGraceDate,
        mealType: MealType.LUNCH,
        now: istDateTimeToUtcDate(postGraceDate, 12 * 60 + 35),
      })
    ).rejects.toThrow(/expired/i);

    // Un-cancel restores a revoked QR pass with fresh credentials instead of leaving it REVOKED
    const futureDate = "2026-12-15";
    await prisma.qrPass.create({
      data: {
        studentId: profile.id,
        mealDate: futureDate,
        mealType: MealType.BREAKFAST,
        code: "old-revoked-code",
        secret: "old-revoked-secret",
        status: QrPassStatus.ISSUED,
      },
    });
    const beforeCutoff = istDateTimeToUtcDate(futureDate, 2 * 60);
    await cancelMealsForStudent({
      userId: studentUser.id,
      dates: [futureDate],
      meals: [MealType.BREAKFAST],
      ipAddress: "127.0.0.1",
      now: beforeCutoff,
    });
    const revokedAfterCancel = await prisma.qrPass.findUnique({
      where: {
        studentId_mealDate_mealType: {
          studentId: profile.id,
          mealDate: futureDate,
          mealType: MealType.BREAKFAST,
        },
      },
    });
    expect(revokedAfterCancel?.status).toBe(QrPassStatus.REVOKED);

    await uncancelMealForStudent({
      userId: studentUser.id,
      mealDate: futureDate,
      mealType: MealType.BREAKFAST,
      now: beforeCutoff,
    });
    const restoredAfterUncancel = await prisma.qrPass.findUnique({
      where: {
        studentId_mealDate_mealType: {
          studentId: profile.id,
          mealDate: futureDate,
          mealType: MealType.BREAKFAST,
        },
      },
    });
    expect(restoredAfterUncancel?.status).toBe(QrPassStatus.ISSUED);
    expect(restoredAfterUncancel?.code).not.toBe("old-revoked-code");
  });

  it("handles unpublished menus, empty reports, Excel/PDF/CSV exports, and Gemini quota fallback", async () => {
    const resolved = await getResolvedMenuForRange("2026-12-04", 2);
    expect(
      resolved.days.every((day) =>
        day.meals.every(
          (m) => m.source === "UNPUBLISHED" && !m.isPublished && m.dishes.length === 0
        )
      )
    ).toBe(true);

    // Empty database report should return clean zeros without crashing
    const emptyReport = await generateReport({
      range: "6m",
      view: "day",
      todayIst: "2026-12-04",
    });
    expect(emptyReport.dataAvailableDays).toBe(0);
    expect(emptyReport.totals.booked).toBe(0);
    expect(emptyReport.insights.length).toBeGreaterThan(0);

    // Excel, PDF, CSV exports work cleanly even on empty/small data
    const xlsx = await createReportExcelBuffer({
      title: "Empty Test",
      startDate: "2026-12-04",
      endDate: "2026-12-04",
      rows: emptyReport.rows,
      totals: emptyReport.totals,
      insights: emptyReport.insights,
    });
    expect(xlsx.subarray(0, 2).toString("utf8")).toBe("PK");

    const pdf = createReportPdfBuffer({
      title: "Empty Test",
      startDate: "2026-12-04",
      endDate: "2026-12-04",
      rows: emptyReport.rows,
      totals: emptyReport.totals,
      insights: emptyReport.insights,
    });
    expect(pdf.subarray(0, 5).toString("utf8")).toBe("%PDF-");

    const csvStream = createReportCsvStream({
      title: "Empty Test",
      startDate: "2026-12-04",
      endDate: "2026-12-04",
      rows: emptyReport.rows,
      totals: emptyReport.totals,
    });
    const csvText = await new Response(csvStream).text();
    expect(csvText).toContain("Label,Booked,Served");
    expect(csvText).toContain('"TOTAL",0,0,0,0,0.00,0');

    // Gemini quota failure returns manual fallback cleanly
    const aiFallback = await getOrGenerateScaledIngredients(
      { dishName: "Dal Tadka", studentCount: 150 },
      {
        geminiClient: {
          async fetchPerServingIngredients() {
            throw new Error("GEMINI_HTTP_429");
          },
        },
      }
    );
    expect(aiFallback.fallbackRequired).toBe(true);
    expect(aiFallback.source).toBe("MANUAL_FALLBACK");
    expect(aiFallback.disclaimer).toBe(APPROXIMATE_DISCLAIMER);
  });
});
