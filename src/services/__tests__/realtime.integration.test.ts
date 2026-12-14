import {
  ApprovalStatus,
  ComplaintStatus,
  MealType,
  PaymentMode,
  PlanType,
  Role,
} from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db/prisma";
import { subscribeRealtimeEvents } from "@/lib/realtime/bus";
import type { RealtimeEnvelope } from "@/lib/realtime/types";
import { hashPassword } from "@/lib/security/crypto";
import { createFixedClock } from "@/lib/time/clock";
import { addIstDays, toIstDateString } from "@/lib/time/ist";
import { approvePendingStudent, suspendStudent } from "@/services/approval.service";
import { cancelMealsForStudent, closeMealForAll, reopenMealForAll } from "@/services/cancellation.service";
import { submitComplaint, updateComplaintByAdmin } from "@/services/complaint.service";
import { prebookGuestsForStudent } from "@/services/guest.service";
import { upsertDailyMenu } from "@/services/menu.service";
import { markAllNotificationsRead, markNotificationRead } from "@/services/notification.service";
import { getLatestRealtimeSeq, getMissedRealtimeEvents } from "@/services/realtime.service";

async function resetRealtimeIntegrationDb() {
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      "realtime_events",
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
      "recipes_cache",
      "audit_log",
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

async function seedBaseFixture() {
  const pwHash = await hashPassword("Pass1234!");
  const admin = await prisma.user.create({
    data: {
      name: "Warden Admin",
      email: "warden.rt@example.edu",
      passwordHash: pwHash,
      role: Role.ADMIN,
      isActive: true,
    },
  });

  await prisma.plan.create({
    data: {
      type: PlanType.MONTHLY,
      name: "Monthly Plan",
      durationDays: 30,
      feePaise: 300000,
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
      emailAdminOnNewReg: false,
      createdById: admin.id,
    },
  });

  const makeStudent = async (idx: number, status: ApprovalStatus = ApprovalStatus.PENDING) => {
    const user = await prisma.user.create({
      data: {
        name: `Student ${idx}`,
        email: `student.${idx}.rt@students.example.com`,
        passwordHash: pwHash,
        role: Role.STUDENT,
        isActive: true,
      },
    });
    const profile = await prisma.studentProfile.create({
      data: {
        userId: user.id,
        usn: `2BA24CS0${String(idx).padStart(2, "0")}`,
        roomNumber: `A-10${idx}`,
        phoneEncrypted: "enc",
        photoFullPath: "full.jpg",
        photoThumbPath: "thumb.jpg",
        consentAcceptedAt: new Date(),
        approvalStatus: status,
      },
    });
    return { user, profile };
  };

  const s1 = await makeStudent(1, ApprovalStatus.PENDING);
  const s2 = await makeStudent(2, ApprovalStatus.PENDING);
  return { admin, s1, s2 };
}

describe("Realtime Outbox, Transaction Safety, Isolation, and Catch-up Integration", () => {
  beforeEach(async () => {
    await resetRealtimeIntegrationDb();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("emits events ONLY on committed transactions and writes ZERO events when a transaction rolls back", async () => {
    const { admin, s1 } = await seedBaseFixture();
    const todayIst = toIstDateString(new Date("2026-12-10T06:00:00.000Z"));
    const captured: RealtimeEnvelope[] = [];
    const unsub = subscribeRealtimeEvents((evt) => captured.push(evt));

    try {
      const baselineSeq = await getLatestRealtimeSeq();
      await approvePendingStudent({
        profileId: s1.profile.id,
        adminUserId: admin.id,
        planType: PlanType.MONTHLY,
        amountPaidPaise: 300000,
        paymentMode: PaymentMode.UPI,
        referenceNote: "UPI-RT-1",
        startDate: todayIst,
        ipAddress: "127.0.0.1",
      });

      const afterFirstApproveSeq = await getLatestRealtimeSeq();
      expect(afterFirstApproveSeq).toBeGreaterThan(baselineSeq);
      expect(captured.some((e) => e.eventType === "student.approved")).toBe(true);

      const countBeforeFailed = await prisma.realtimeEvent.count();
      const capturedBeforeFailed = captured.length;

      // Double-approve fails with ConflictError -> transaction MUST rollback and emit nothing
      await expect(
        approvePendingStudent({
          profileId: s1.profile.id,
          adminUserId: admin.id,
          planType: PlanType.MONTHLY,
          amountPaidPaise: 300000,
          paymentMode: PaymentMode.CASH,
          referenceNote: "DUP-FAIL",
          startDate: todayIst,
          ipAddress: "127.0.0.1",
        })
      ).rejects.toThrow(/already processed/i);

      expect(await prisma.realtimeEvent.count()).toBe(countBeforeFailed);
      expect(captured.length).toBe(capturedBeforeFailed);
    } finally {
      unsub();
    }
  });

  it("enforces per-student isolation, catches up missed events after disconnect, and updates complaints & notifications", async () => {
    const { admin, s1, s2 } = await seedBaseFixture();
    const clock = createFixedClock(new Date("2026-12-10T03:00:00.000Z"));
    const tomorrowIst = addIstDays(toIstDateString(clock.now()), 1);

    await approvePendingStudent({
      profileId: s1.profile.id,
      adminUserId: admin.id,
      planType: PlanType.MONTHLY,
      amountPaidPaise: 300000,
      paymentMode: PaymentMode.UPI,
      startDate: toIstDateString(clock.now()),
      ipAddress: "127.0.0.1",
      clock,
    });
    await approvePendingStudent({
      profileId: s2.profile.id,
      adminUserId: admin.id,
      planType: PlanType.MONTHLY,
      amountPaidPaise: 300000,
      paymentMode: PaymentMode.UPI,
      startDate: toIstDateString(clock.now()),
      ipAddress: "127.0.0.1",
      clock,
    });

    const seqAfterApprovals = await getLatestRealtimeSeq();

    // Student 1 submits complaint -> Admin updates status + response
    const submitted = await submitComplaint({
      userId: s1.user.id,
      subject: "Water cooler warm",
      message: "Refill needed on block B floor 2.",
    });

    await updateComplaintByAdmin({
      complaintId: submitted.complaint.id,
      adminUserId: admin.id,
      status: ComplaintStatus.RESOLVED,
      adminResponse: "Filter replaced and cooled.",
      ipAddress: "127.0.0.1",
    });

    // Student 2 cancels meal & books guest; Admin edits menu + closes/reopens dinner
    await cancelMealsForStudent({
      userId: s2.user.id,
      dates: [tomorrowIst],
      meals: [MealType.LUNCH],
      ipAddress: "127.0.0.1",
      clock,
    });

    await prebookGuestsForStudent({
      userId: s2.user.id,
      mealDate: tomorrowIst,
      mealType: MealType.LUNCH,
      guestCount: 1,
      paymentMode: PaymentMode.UPI,
      ipAddress: "127.0.0.1",
      clock,
    });

    await upsertDailyMenu({
      adminUserId: admin.id,
      mealDate: tomorrowIst,
      mealType: MealType.LUNCH,
      dishes: ["Chapati", "Jolada Rotti", "Dal Tadka"],
      ipAddress: "127.0.0.1",
    });

    await closeMealForAll({
      adminUserId: admin.id,
      mealDate: tomorrowIst,
      mealType: MealType.DINNER,
      reason: "Maintenance check",
      ipAddress: "127.0.0.1",
      now: clock.now(),
    });
    await reopenMealForAll({
      adminUserId: admin.id,
      mealDate: tomorrowIst,
      mealType: MealType.DINNER,
      reason: "Maintenance completed early",
      ipAddress: "127.0.0.1",
      now: clock.now(),
    });

    // Missed-event catch-up for Student 1 since seqAfterApprovals
    const missedForS1 = await getMissedRealtimeEvents(
      { userId: s1.user.id, role: Role.STUDENT, approvalStatus: ApprovalStatus.APPROVED },
      seqAfterApprovals
    );
    const s1Types = missedForS1.events.map((e) => e.eventType);
    expect(s1Types).toContain("complaint.updated");
    expect(s1Types).toContain("menu.daily_updated");
    expect(s1Types).toContain("meal.closed");
    expect(s1Types).toContain("meal.reopened");
    // Isolation checks: S1 MUST NOT see S2's personal cancellation/guest booking or admin-only events
    expect(missedForS1.events.every((e) => e.channel !== `student:${s2.user.id}`)).toBe(true);
    expect(missedForS1.events.every((e) => e.channel !== "admin")).toBe(true);
    expect(s1Types).not.toContain("meal.cancelled");
    expect(s1Types).not.toContain("guest.booked");
    expect(s1Types).not.toContain("complaint.submitted");

    // Admin sees admin events cleanly
    const missedForAdmin = await getMissedRealtimeEvents(
      { userId: admin.id, role: Role.ADMIN },
      seqAfterApprovals
    );
    const adminTypes = missedForAdmin.events.map((e) => e.eventType);
    expect(adminTypes).toContain("complaint.submitted");
    expect(adminTypes).toContain("meal.cancelled");
    expect(adminTypes).toContain("guest.booked");
    expect(missedForAdmin.events.every((e) => e.channel === "admin")).toBe(true);

    // Suspending S1 drops broadcast:students authorization cleanly
    await suspendStudent({
      profileId: s1.profile.id,
      adminUserId: admin.id,
      reason: "Discipline hold",
      ipAddress: "127.0.0.1",
    });

    const missedWhileSuspended = await getMissedRealtimeEvents(
      { userId: s1.user.id, role: Role.STUDENT, approvalStatus: ApprovalStatus.SUSPENDED },
      seqAfterApprovals
    );
    expect(missedWhileSuspended.events.every((e) => e.channel === `student:${s1.user.id}`)).toBe(
      true
    );

    // Notification read & mark-all-read emit notification.read
    const adminNotifs = await prisma.notification.findMany({ where: { userId: admin.id } });
    expect(adminNotifs.length).toBeGreaterThan(0);
    const seqBeforeRead = await getLatestRealtimeSeq();
    await markNotificationRead(admin.id, adminNotifs[0]!.id, "ADMIN");
    await markAllNotificationsRead(admin.id, "ADMIN");

    const readSync = await getMissedRealtimeEvents(
      { userId: admin.id, role: Role.ADMIN },
      seqBeforeRead
    );
    expect(readSync.events.filter((e) => e.eventType === "notification.read").length).toBeGreaterThanOrEqual(
      2
    );
  });
});
