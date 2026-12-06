import { ApprovalStatus, PaymentMode, PlanType, Role } from "@prisma/client";
import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db/prisma";
import { createFixedClock } from "@/lib/time/clock";
import { studentRepository } from "@/repositories/student.repository";
import { approvePendingStudent } from "@/services/approval.service";
import { registerStudent, verifyRegistrationOtp } from "@/services/auth.service";
import { getAdminNotificationSummary } from "@/services/notification.service";
import { generateReport, getAdminDashboardSummary } from "@/services/report.service";
import { seedDemoDataset } from "../../../prisma/demo-seed";
import { verifyDemoInvariants } from "../../../prisma/demo-verify";

async function resetTestDatabase() {
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      "trusted_devices",
      "rate_limits",
      "otp_codes",
      "email_logs",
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

describe("Phase 3 Demo Seed & 30-day Report Real-PG Integration", () => {
  beforeEach(async () => {
    await resetTestDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("seeds 50 demo students, passes all invariant checks, and computes accurate reports", async () => {
    const now = new Date("2026-12-04T07:00:00.000Z"); // 2026-12-04 12:30 IST
    const seeded = await seedDemoDataset(prisma, {
      now,
      env: { ...process.env, NODE_ENV: "test", DEMO_MODE: "true", DEMO_DATABASE: "true" },
    });

    expect(seeded.studentsSeeded).toBe(50);
    expect(seeded.photosGenerated).toBe(50);

    const studentCount = await prisma.studentProfile.count();
    expect(studentCount).toBe(50);

    const verifyReport = await verifyDemoInvariants(prisma, now, {
      ...process.env,
      NODE_ENV: "test",
      DEMO_MODE: "true",
    });
    const failedChecks = verifyReport.checks.filter((c) => !c.passed);
    expect(failedChecks).toEqual([]);
    expect(verifyReport.ok).toBe(true);

    // Re-running demo:seed should be idempotent without creating duplicate records
    const reseeded = await seedDemoDataset(prisma, {
      now,
      env: { ...process.env, NODE_ENV: "test", DEMO_MODE: "true", DEMO_DATABASE: "true" },
    });
    expect(reseeded.alreadySeeded).toBe(true);
    expect(await prisma.studentProfile.count()).toBe(50);

    const report12m = await generateReport({
      range: "12m",
      view: "meal",
      todayIst: "2026-12-04",
    });

    expect(report12m.dataAvailableDays).toBeGreaterThanOrEqual(30);
    expect(report12m.rows).toHaveLength(3);
    expect(report12m.totals.served).toBeGreaterThan(0);
    expect(report12m.totals.cancelled).toBeGreaterThan(0);
    expect(report12m.totals.guests).toBeGreaterThan(0);
    expect(report12m.insights.some((l) => l.includes("attendance"))).toBe(true);
  });

  it("places a live registration at the top of the 50-student pending queue, notifies admins, and approves as MESS-0046", async () => {
    const prevDemoMode = process.env.DEMO_MODE;
    process.env.DEMO_MODE = "true";

    try {
      const seedNow = new Date("2026-12-04T07:00:00.000Z"); // 2026-12-04 12:30 IST
      await seedDemoDataset(prisma, {
        now: seedNow,
        skipPhotos: true,
        env: { ...process.env, NODE_ENV: "test", DEMO_MODE: "true", DEMO_DATABASE: "true" },
      });

      const admin = await prisma.user.findFirstOrThrow({ where: { role: Role.ADMIN } });
      const beforeSummary = await getAdminDashboardSummary(seedNow);
      expect(beforeSummary.pendingApprovalsCount).toBe(3);

      const notifBefore = await getAdminNotificationSummary(admin.id);
      const liveNow = new Date("2026-12-04T07:05:00.000Z");
      const liveClock = createFixedClock(liveNow);
      const photoBuffer = await sharp({
        create: { width: 120, height: 120, channels: 3, background: { r: 29, g: 133, b: 95 } },
      })
        .png()
        .toBuffer();

      const reg = await registerStudent({
        name: "Guide Live Demo",
        usn: "2BA25CS902",
        roomNumber: "C-108",
        phone: "9876501234",
        email: "guide.live@students.example.com",
        password: "GuidePass123!",
        turnstileToken: "test-turnstile-token",
        photoBuffer,
        ipAddress: "127.0.0.1",
        clock: liveClock,
      });

      expect(reg.demoOtpCode).toMatch(/^\d{6}$/);

      await verifyRegistrationOtp({
        email: "guide.live@students.example.com",
        code: reg.demoOtpCode!,
        ipAddress: "127.0.0.1",
        clock: liveClock,
      });

      const pendingQueue = await studentRepository.listStudents({
        status: ApprovalStatus.PENDING,
      });
      expect(pendingQueue).toHaveLength(4);
      expect(pendingQueue[0]?.usn).toBe("2BA25CS902");
      expect(pendingQueue[0]?.user.name).toBe("Guide Live Demo");

      const notifAfter = await getAdminNotificationSummary(admin.id);
      expect(notifAfter.unreadCount).toBe(notifBefore.unreadCount + 1);
      expect(notifAfter.pendingApprovalsCount).toBe(4);
      expect(
        notifAfter.notifications.some(
          (n) => n.title === "New registration request" && n.body.includes("Guide Live Demo")
        )
      ).toBe(true);

      const duringSummary = await getAdminDashboardSummary(liveNow);
      expect(duringSummary.pendingApprovalsCount).toBe(4);

      const approveResult = await approvePendingStudent({
        profileId: reg.profileId,
        adminUserId: admin.id,
        planType: PlanType.MONTHLY,
        amountPaidPaise: 300000,
        paymentMode: PaymentMode.UPI,
        referenceNote: "Live walkthrough UPI",
        startDate: "2026-12-04",
        ipAddress: "127.0.0.1",
        clock: liveClock,
      });

      expect(approveResult.messId).toBe("MESS-0046");

      const afterSummary = await getAdminDashboardSummary(liveNow);
      expect(afterSummary.pendingApprovalsCount).toBe(3);
      // Breakfast at 12:30 IST is already locked, while upcoming Dinner (index 2) is unlocked and increments
      expect(afterSummary.todayCounts[2]?.eligibleCount).toBe(
        (beforeSummary.todayCounts[2]?.eligibleCount ?? 0) + 1
      );
    } finally {
      process.env.DEMO_MODE = prevDemoMode;
    }
  });
});
