import fs from "node:fs/promises";
import path from "node:path";
import {
  CancellationStatus,
  MealType,
  PaymentMode,
  PlanType,
  PrismaClient,
  QrPassStatus,
  Role,
  ServeMethod,
} from "@prisma/client";
import { assertDemoSeedAllowed } from "../src/lib/env";
import { generateOpaqueToken, hashPassword } from "../src/lib/security/crypto";
import { processStudentPhoto, storeStudentPhotos } from "../src/lib/storage/photo";
import { createFixedClock } from "../src/lib/time/clock";
import {
  addIstDays,
  getIstDayOfWeek,
  istDateTimeToUtcDate,
  toIstDateString,
} from "../src/lib/time/ist";
import {
  approvePendingStudent,
  rejectPendingStudent,
  suspendStudent,
} from "../src/services/approval.service";
import { registerStudent, verifyRegistrationOtp } from "../src/services/auth.service";
import {
  cancelMealsForStudent,
  uncancelMealForStudent,
} from "../src/services/cancellation.service";
import { markComplaintReadByAdmin, submitComplaint } from "../src/services/complaint.service";
import { getMealCountsAndEnsureSnapshot } from "../src/services/counts.service";
import { prebookGuestsForStudent, recordWalkInGuest } from "../src/services/guest.service";
import { getMealScheduleForDate } from "../src/services/lifecycle.service";
import { normalizeDishList, upsertDailyMenu } from "../src/services/menu.service";
import { submitMealRating } from "../src/services/rating.service";
import { markStudentRefundPaid } from "../src/services/refund.service";
import {
  CYCLE_NORTH_KARNATAKA_MENU,
  DEMO_STUDENTS,
  renderInitialsAvatarBuffer,
  WEEKLY_NORTH_KARNATAKA_MENU,
} from "./demo-data";
import { loadLocalEnvForCli } from "./demo-env";

const DEMO_STUDENT_PASSWORD = "DemoStudent123!";
const SECOND_ADMIN_EMAIL = "warden.desk@staff.example.com";
const SECOND_ADMIN_PASSWORD = "DemoAdmin123!";

async function ensureDemoAssets(rootDir: string = process.cwd()): Promise<string[]> {
  const dir = path.join(rootDir, "demo-assets");
  await fs.mkdir(dir, { recursive: true });
  const samples = [
    { file: "sample-student-1.png", name: "Riya Deshpande", colorIdx: 0 },
    { file: "sample-student-2.png", name: "Aravind Joshi", colorIdx: 1 },
    { file: "sample-student-3.png", name: "Neha Kulkarni", colorIdx: 2 },
  ];
  const createdPaths: string[] = [];
  for (const s of samples) {
    const outPath = path.join(dir, s.file);
    const buf = await renderInitialsAvatarBuffer(s.name, s.colorIdx, "png");
    await fs.writeFile(outPath, buf);
    createdPaths.push(outPath);
  }
  return createdPaths;
}

async function writeLocalCredentialsFile(
  rootDir: string,
  primaryAdminEmail: string,
  primaryAdminPassword: string,
  nowIst: string
) {
  const outPath = path.join(rootDir, "demo-credentials.local.md");
  const lines = [
    "# MessMate Local Demo Credentials (DO NOT COMMIT)",
    "",
    `Generated on IST Date: ${nowIst}`,
    "",
    "## Admin Accounts (OTP required on every login — also shown in Admin Demo OTP Helper)",
    `- Primary Admin: \`${primaryAdminEmail}\` / \`${primaryAdminPassword}\``,
    `- Co-Warden Admin: \`${SECOND_ADMIN_EMAIL}\` / \`${SECOND_ADMIN_PASSWORD}\``,
    "",
    "## Sample Student Accounts (Password for all seeded students: `DemoStudent123!`)",
    "- Active Approved (`MESS-0023` Monthly): `eshwar.chavan@students.example.com`",
    "- Active Approved (`MESS-0028` Semester): `lakshmi.upadhyay@students.example.com`",
    "- Active Approved (`MESS-0045` Year): `suresh.kulkarni2@students.example.com`",
    "- Expiring Within 5 Days (`MESS-0012`..`MESS-0017`): `harish.reddy@students.example.com`",
    "- In Grace Period (`MESS-0007`..`MESS-0011`): `niharika.pai@students.example.com`",
    "- Expired Past Grace (`MESS-0003`..`MESS-0006`): `pooja.nadkarni@students.example.com`",
    "- Pending (>24h): `aarav.kulkarni@students.example.com`",
    "- Pending (Recent): `diya.deshmukh@students.example.com`, `rohan.patil@students.example.com`",
    "- Rejected (Payment not received): `ananya.hegde@students.example.com`",
    "- Suspended (`MESS-0001`): `sneha.bhat@students.example.com`",
    "",
    "## Guide Live Registration Sample Photos",
    "- `demo-assets/sample-student-1.png`",
    "- `demo-assets/sample-student-2.png`",
    "- `demo-assets/sample-student-3.png`",
    "",
  ];
  await fs.writeFile(outPath, lines.join("\n"), "utf8");
  return outPath;
}

export interface DemoSeedOptions {
  now?: Date;
  skipPhotos?: boolean;
  env?: Record<string, string | undefined>;
  rootDir?: string;
}

export async function seedDemoDataset(
  prisma: PrismaClient,
  optionsOrDate: Date | DemoSeedOptions = {}
) {
  const options: DemoSeedOptions =
    optionsOrDate instanceof Date ? { now: optionsOrDate } : optionsOrDate;
  const env = options.env ?? process.env;
  assertDemoSeedAllowed("demo:seed", env);

  const rootDir = options.rootDir ?? process.cwd();
  const now = options.now ?? new Date();
  const todayIst = toIstDateString(now);

  const primaryAdminEmail = (env.ADMIN_SEED_EMAIL ?? "admin@example.edu").trim().toLowerCase();
  const primaryAdminPassword = env.ADMIN_SEED_PASSWORD ?? "ChangeMeStrongPass123!";
  const primaryAdminName = (env.ADMIN_SEED_NAME ?? "Mess Administrator").trim();

  await ensureDemoAssets(rootDir);

  const existingSeedCount = await prisma.user.count({
    where: { role: Role.STUDENT, email: { endsWith: "@students.example.com" } },
  });
  if (existingSeedCount >= DEMO_STUDENTS.length) {
    const credsFile = await writeLocalCredentialsFile(
      rootDir,
      primaryAdminEmail,
      primaryAdminPassword,
      todayIst
    );
    return {
      alreadySeeded: true,
      studentsSeeded: existingSeedCount,
      photosGenerated: 0,
      credentialsFile: credsFile,
    };
  }

  // 1. Ensure 2 Admin accounts (Primary from env + Co-Warden)
  const primaryAdminHash = await hashPassword(primaryAdminPassword);
  const admin1 = await prisma.user.upsert({
    where: { email: primaryAdminEmail },
    update: {},
    create: {
      email: primaryAdminEmail,
      name: primaryAdminName,
      passwordHash: primaryAdminHash,
      role: Role.ADMIN,
      isActive: true,
      emailVerifiedAt: now,
    },
  });

  const admin2Hash = await hashPassword(SECOND_ADMIN_PASSWORD);
  const admin2 = await prisma.user.upsert({
    where: { email: SECOND_ADMIN_EMAIL },
    update: {},
    create: {
      email: SECOND_ADMIN_EMAIL,
      name: "Kavitha Rao (Co-Warden)",
      passwordHash: admin2Hash,
      role: Role.ADMIN,
      isActive: true,
      emailVerifiedAt: now,
    },
  });

  // 2. Ensure Plans, MealSettings, and Active Term covering the full history + plan horizons
  const monthlyPlan = await prisma.plan.upsert({
    where: { type: PlanType.MONTHLY },
    update: { durationDays: 30, feePaise: 300000, graceDays: 5, isActive: true },
    create: {
      type: PlanType.MONTHLY,
      name: "Monthly Mess Plan",
      durationDays: 30,
      feePaise: 300000,
      graceDays: 5,
    },
  });
  const semesterPlan = await prisma.plan.upsert({
    where: { type: PlanType.SEMESTER },
    update: { durationDays: 150, feePaise: 1400000, graceDays: 5, isActive: true },
    create: {
      type: PlanType.SEMESTER,
      name: "Semester Mess Plan",
      durationDays: 150,
      feePaise: 1400000,
      graceDays: 5,
    },
  });
  const yearPlan = await prisma.plan.upsert({
    where: { type: PlanType.YEAR },
    update: { durationDays: 300, feePaise: 2600000, graceDays: 5, isActive: true },
    create: {
      type: PlanType.YEAR,
      name: "Annual Mess Plan",
      durationDays: 300,
      feePaise: 2600000,
      graceDays: 5,
    },
  });

  const settingEffectiveFrom = addIstDays(todayIst, -200);
  await prisma.mealSetting.upsert({
    where: { effectiveFrom: settingEffectiveFrom },
    update: {},
    create: {
      effectiveFrom: settingEffectiveFrom,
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
      createdById: admin1.id,
    },
  });

  await prisma.auditLog.create({
    data: {
      actorId: admin1.id,
      actorRole: Role.ADMIN,
      action: "MEAL_SETTINGS_UPDATED",
      targetType: "MealSetting",
      targetId: settingEffectiveFrom,
      afterJson: {
        effectiveFrom: settingEffectiveFrom,
        refundValuePaise: 4000,
        guestMealFeePaise: 6000,
      },
      ipAddress: "127.0.0.1",
      createdAt: istDateTimeToUtcDate(addIstDays(todayIst, -35), 9 * 60),
    },
  });

  const termStart = addIstDays(todayIst, -180);
  const termEnd = addIstDays(todayIst, 300);
  const existingTerm = await prisma.term.findFirst({ where: { isActive: true } });
  const term =
    existingTerm ??
    (await prisma.term.create({
      data: {
        name: "Academic Term 2026-27",
        startDate: termStart,
        endDate: termEnd,
        isActive: true,
        createdById: admin1.id,
      },
    }));

  // 3. Seed North Karnataka Pure-Veg Weekly Template, 7-day Cycle, and Manual Overrides (30 past + today + 14 next = 45 days)
  for (const tpl of WEEKLY_NORTH_KARNATAKA_MENU) {
    const norm = normalizeDishList(tpl.dishes);
    await prisma.menuTemplate.upsert({
      where: { dayOfWeek_mealType: { dayOfWeek: tpl.dayOfWeek, mealType: tpl.mealType } },
      update: { dishes: norm.displayDishes, normalizedDishes: norm.normalizedDishes },
      create: {
        dayOfWeek: tpl.dayOfWeek,
        mealType: tpl.mealType,
        dishes: norm.displayDishes,
        normalizedDishes: norm.normalizedDishes,
        updatedById: admin1.id,
      },
    });
  }

  const cycleAnchor = addIstDays(todayIst, -30);
  for (const cyc of CYCLE_NORTH_KARNATAKA_MENU) {
    const norm = normalizeDishList(cyc.dishes);
    await prisma.menuCycle.upsert({
      where: { dayIndex_mealType: { dayIndex: cyc.dayIndex, mealType: cyc.mealType } },
      update: {
        cycleLength: 7,
        anchorDate: cycleAnchor,
        dishes: norm.displayDishes,
        normalizedDishes: norm.normalizedDishes,
      },
      create: {
        cycleLength: 7,
        dayIndex: cyc.dayIndex,
        mealType: cyc.mealType,
        dishes: norm.displayDishes,
        normalizedDishes: norm.normalizedDishes,
        anchorDate: cycleAnchor,
        updatedById: admin1.id,
      },
    });
  }

  // Seed manual day edits & weekend specials across past 30 days and next 14 days
  const dailyEdits: Array<{ offset: number; meal: MealType; dishes: string[]; hourMin: number }> = [
    {
      offset: -21,
      meal: MealType.LUNCH,
      dishes: ["Jolada Rotti", "Ennegayi", "Girmit Special", "Holige", "Buttermilk"],
      hourMin: 6 * 60,
    },
    {
      offset: -14,
      meal: MealType.DINNER,
      dishes: ["Chapati", "Mixed Veg Curry", "Veg Biryani", "Mysore Pak"],
      hourMin: 11 * 60,
    },
    {
      offset: -7,
      meal: MealType.BREAKFAST,
      dishes: ["Shavige Bath", "Vada", "Sambar", "Coconut Chutney"],
      hourMin: 5 * 60,
    },
    {
      offset: 0,
      meal: MealType.LUNCH,
      dishes: ["Jolada Rotti", "Ennegayi", "Vegetable Pulao", "Dal Fry", "Curd Rice"],
      hourMin: 6 * 60,
    },
    {
      offset: 2,
      meal: MealType.LUNCH,
      dishes: ["Puri", "Aloo Bhaji", "Vegetable Pulao", "Mysore Pak"],
      hourMin: 8 * 60,
    },
    {
      offset: 6,
      meal: MealType.DINNER,
      dishes: ["Jolada Rotti", "Jhunka", "Khichdi", "Poha Holige"],
      hourMin: 10 * 60,
    },
  ];

  for (const edit of dailyEdits) {
    const d = addIstDays(todayIst, edit.offset);
    const editNow = istDateTimeToUtcDate(d, edit.hourMin);
    await upsertDailyMenu({
      adminUserId: edit.offset % 2 === 0 ? admin1.id : admin2.id,
      mealDate: d,
      mealType: edit.meal,
      dishes: edit.dishes,
      ipAddress: "10.0.1.10",
      clock: createFixedClock(editNow),
    });
  }

  // 4. Seed Photos & Register/Verify all 50 Students via real services
  const skipPhotoImage = await renderInitialsAvatarBuffer("MessMate Demo", 0, "jpeg");
  const skipStored = options.skipPhotos
    ? await storeStudentPhotos(await processStudentPhoto(skipPhotoImage))
    : null;
  let photosGenerated = skipStored ? 1 : 0;

  interface SeededStudentRuntime {
    spec: (typeof DEMO_STUDENTS)[number];
    userId: string;
    profileId: string;
    messId: string | null;
    startDate: string | null;
    endDate: string | null;
    feePaise: number;
    suspendedIstDate: string | null;
  }

  const runtimes: SeededStudentRuntime[] = [];

  for (const spec of DEMO_STUDENTS) {
    const rawPhoto = options.skipPhotos
      ? skipPhotoImage
      : await renderInitialsAvatarBuffer(spec.name, spec.index, "jpeg");
    if (!options.skipPhotos) photosGenerated++;

    const submitTime =
      spec.bucket === "PENDING_OLD"
        ? new Date(now.getTime() - 36 * 60 * 60 * 1000)
        : spec.bucket === "PENDING_RECENT"
          ? new Date(now.getTime() - (spec.index === 1 ? 3 * 60 : 35) * 60 * 1000)
          : istDateTimeToUtcDate(
              addIstDays(todayIst, spec.bucket === "REJECTED" ? -5 - spec.index : -32),
              10 * 60 + spec.index
            );

    const syntheticIp = `10.42.${Math.floor(spec.index / 250)}.${(spec.index % 250) + 1}`;
    const regClock = createFixedClock(submitTime);

    const reg = await registerStudent(
      {
        name: spec.name,
        usn: spec.usn,
        roomNumber: spec.room,
        phone: spec.phone,
        email: spec.email,
        password: DEMO_STUDENT_PASSWORD,
        turnstileToken: "dev-bypass-token",
        photoBuffer: rawPhoto,
        ipAddress: syntheticIp,
        clock: regClock,
      },
      { turnstile: { verify: async () => true } }
    );

    const latestOtp = await prisma.otpCode.findFirst({
      where: { email: spec.email },
      orderBy: { createdAt: "desc" },
    });
    const code = latestOtp?.demoPlainCode;
    if (code) {
      await verifyRegistrationOtp({
        email: spec.email,
        code,
        ipAddress: syntheticIp,
        clock: createFixedClock(new Date(submitTime.getTime() + 60_000)),
      });
    } else {
      await prisma.user.update({
        where: { id: reg.userId },
        data: { emailVerifiedAt: new Date(submitTime.getTime() + 60_000) },
      });
    }

    if (spec.bucket === "REJECTED") {
      await rejectPendingStudent({
        profileId: reg.profileId,
        adminUserId: admin2.id,
        reason: spec.reason ?? "Documents verification failed",
        releaseUsn: false,
        ipAddress: "10.0.1.10",
        clock: createFixedClock(new Date(submitTime.getTime() + 4 * 60 * 60 * 1000)),
      });
      runtimes.push({
        spec,
        userId: reg.userId,
        profileId: reg.profileId,
        messId: null,
        startDate: null,
        endDate: null,
        feePaise: 0,
        suspendedIstDate: null,
      });
      continue;
    }

    if (spec.bucket === "PENDING_OLD" || spec.bucket === "PENDING_RECENT") {
      runtimes.push({
        spec,
        userId: reg.userId,
        profileId: reg.profileId,
        messId: null,
        startDate: null,
        endDate: null,
        feePaise: 0,
        suspendedIstDate: null,
      });
      continue;
    }

    // 45 Students Approved sequentially -> MESS-0001 .. MESS-0045
    const planType = spec.planType ?? PlanType.MONTHLY;
    const planRecord =
      planType === PlanType.YEAR
        ? yearPlan
        : planType === PlanType.SEMESTER
          ? semesterPlan
          : monthlyPlan;
    const durationDays = planType === PlanType.MONTHLY ? 30 : planRecord.durationDays;

    const startDate =
      spec.targetEndOffsetDays !== undefined
        ? addIstDays(addIstDays(todayIst, spec.targetEndOffsetDays), -(durationDays - 1))
        : addIstDays(todayIst, spec.targetStartOffsetDays ?? -20);

    const approveTime = istDateTimeToUtcDate(
      startDate > todayIst ? todayIst : startDate,
      9 * 60 + (spec.index % 60)
    );
    const { messId, subscription } = await approvePendingStudent({
      profileId: reg.profileId,
      adminUserId: spec.index % 3 === 0 ? admin2.id : admin1.id,
      planType,
      amountPaidPaise: planRecord.feePaise,
      paymentMode: spec.index % 2 === 0 ? PaymentMode.UPI : PaymentMode.CASH,
      referenceNote:
        spec.index % 2 === 0
          ? `UPI-2BA-${String(1000 + spec.index)}`
          : `CASH-RCPT-${String(200 + spec.index)}`,
      startDate,
      ipAddress: "10.0.1.10",
      clock: createFixedClock(approveTime),
    });

    const suspendedIstDate =
      spec.bucket === "SUSPENDED" ? addIstDays(todayIst, spec.index === 5 ? -4 : -2) : null;

    runtimes.push({
      spec,
      userId: reg.userId,
      profileId: reg.profileId,
      messId,
      startDate: subscription.startDate,
      endDate: subscription.endDate,
      feePaise: subscription.amountPaidPaise,
      suspendedIstDate,
    });
  }

  const approvedRuntimes = runtimes.filter((r) => r.messId !== null);

  // 5. Simulate multi-day cancellations + ~10% daily cancellations (higher on weekends) + un-cancellations
  const meals = [MealType.BREAKFAST, MealType.LUNCH, MealType.DINNER];
  const cancelledSet = new Set<string>(); // `${profileId}:${mealDate}:${mealType}`
  const adminLateCancelSet = new Set<string>();

  // 4 students with 3-5 day multi-day leave blocks (all strictly before cut-off)
  const blockStudents = [
    approvedRuntimes[17]!,
    approvedRuntimes[21]!,
    approvedRuntimes[28]!,
    approvedRuntimes[35]!,
  ];
  for (let bIdx = 0; bIdx < blockStudents.length; bIdx++) {
    const bs = blockStudents[bIdx]!;
    const blockStart = addIstDays(todayIst, -18 + bIdx * 4);
    const len = 3 + (bIdx % 3); // 3, 4, 5 days
    const blockDates: string[] = [];
    for (let dOff = 0; dOff < len; dOff++) {
      const md = addIstDays(blockStart, dOff);
      if (bs.startDate && bs.endDate && md >= bs.startDate && md <= bs.endDate) {
        blockDates.push(md);
      }
    }
    if (blockDates.length > 0) {
      const cancelMoment = istDateTimeToUtcDate(blockDates[0]!, 1 * 60);
      await cancelMealsForStudent({
        userId: bs.userId,
        dates: blockDates,
        meals,
        ipAddress: "10.42.0.99",
        clock: createFixedClock(cancelMoment),
      });
      for (const md of blockDates) {
        for (const mt of meals) cancelledSet.add(`${bs.profileId}:${md}:${mt}`);
      }
    }
  }

  // Chronological day-by-day simulation (-29 .. 0): cancellations, QR passes, snapshots, guests, and suspension cut-overs
  const suspendedAtOffset: Record<number, SeededStudentRuntime[]> = {};
  for (const rt of approvedRuntimes) {
    if (rt.suspendedIstDate) {
      const idx = rt.spec.index === 5 ? -4 : -2;
      suspendedAtOffset[idx] = suspendedAtOffset[idx] ?? [];
      suspendedAtOffset[idx]!.push(rt);
    }
  }

  for (let dayOffset = -29; dayOffset <= 0; dayOffset++) {
    const mealDate = addIstDays(todayIst, dayOffset);
    const dow = getIstDayOfWeek(mealDate);
    const isWeekend = dow === 0 || dow === 6;

    // Suspend students whose suspension occurred at start of this IST day
    for (const sRt of suspendedAtOffset[dayOffset] ?? []) {
      await suspendStudent({
        profileId: sRt.profileId,
        adminUserId: admin1.id,
        reason: sRt.spec.reason ?? "Suspended by warden",
        ipAddress: "10.0.1.10",
        clock: createFixedClock(istDateTimeToUtcDate(mealDate, 1 * 60)),
      });
    }

    const cancelledRowsThisDay: Array<{
      studentId: string;
      mealDate: string;
      mealType: MealType;
      status: CancellationStatus;
      refundPaise: number;
      cancelledAt: Date;
      isAdminAction: boolean;
      adminId?: string;
      reason?: string;
    }> = [];

    for (let mIdx = 0; mIdx < meals.length; mIdx++) {
      const mealType = meals[mIdx]!;
      const schedule = await getMealScheduleForDate(mealDate, mealType);
      const isFutureToNow = dayOffset === 0 && now.getTime() < schedule.cutoffUtc.getTime();
      if (isFutureToNow) continue;

      for (let rIdx = 0; rIdx < approvedRuntimes.length; rIdx++) {
        const rt = approvedRuntimes[rIdx]!;
        if (!rt.startDate || !rt.endDate) continue;
        if (rt.suspendedIstDate && mealDate >= rt.suspendedIstDate) continue;
        const graceEnd = addIstDays(rt.endDate, 5);
        if (mealDate < rt.startDate || mealDate > graceEnd) continue;

        const key = `${rt.profileId}:${mealDate}:${mealType}`;
        if (cancelledSet.has(key)) continue;

        // Higher weekend cancellation (~18%), weekday (~9%)
        const hashVal = (Math.abs(dayOffset) * 13 + rIdx * 7 + mIdx * 3) % 100;
        const cancelThreshold = isWeekend ? 18 : 9;
        if (hashVal < cancelThreshold) {
          cancelledSet.add(key);
          cancelledRowsThisDay.push({
            studentId: rt.profileId,
            mealDate,
            mealType,
            status: CancellationStatus.CANCELLED,
            refundPaise: 4000,
            cancelledAt: new Date(schedule.cutoffUtc.getTime() - (30 + (rIdx % 90)) * 60 * 1000),
            isAdminAction: false,
          });
        }
      }
    }

    if (cancelledRowsThisDay.length > 0) {
      for (const row of cancelledRowsThisDay) {
        await prisma.cancellation.upsert({
          where: {
            studentId_mealDate_mealType: {
              studentId: row.studentId,
              mealDate: row.mealDate,
              mealType: row.mealType,
            },
          },
          update: {},
          create: row,
        });
      }
    }

    // Un-cancel 3 meals through real service cleanly before cut-off
    if (dayOffset === -10 || dayOffset === -5) {
      const targetRt = approvedRuntimes[23 + Math.abs(dayOffset % 3)]!;
      const md = mealDate;
      const mt = MealType.DINNER;
      const key = `${targetRt.profileId}:${md}:${mt}`;
      if (cancelledSet.has(key)) {
        const sched = await getMealScheduleForDate(md, mt);
        await uncancelMealForStudent({
          userId: targetRt.userId,
          mealDate: md,
          mealType: mt,
          clock: createFixedClock(new Date(sched.cutoffUtc.getTime() - 10 * 60 * 1000)),
        });
        cancelledSet.delete(key);
      }
    }

    // Pre-booked & walk-in Guests (~25 guests over 30 days)
    if (dayOffset < 0 && Math.abs(dayOffset) % 2 === 0) {
      const host = approvedRuntimes[(22 + Math.abs(dayOffset)) % approvedRuntimes.length]!;
      if (
        host.startDate &&
        host.endDate &&
        mealDate >= host.startDate &&
        mealDate <= host.endDate &&
        (!host.suspendedIstDate || mealDate < host.suspendedIstDate)
      ) {
        const guestMeal = Math.abs(dayOffset) % 4 === 0 ? MealType.DINNER : MealType.LUNCH;
        const sched = await getMealScheduleForDate(mealDate, guestMeal);
        if (Math.abs(dayOffset) % 4 === 0) {
          const prebooked = await prebookGuestsForStudent({
            userId: host.userId,
            mealDate,
            mealType: guestMeal,
            guestCount: 2,
            paymentMode: PaymentMode.UPI,
            ipAddress: "10.42.0.50",
            clock: createFixedClock(new Date(sched.guestCutoffUtc.getTime() - 30 * 60 * 1000)),
          });
          await prisma.guest.update({
            where: { id: prebooked.id },
            data: { servedCount: 2, qrCodes: [] },
          });
        } else {
          await recordWalkInGuest({
            adminUserId: admin1.id,
            mealDate,
            mealType: guestMeal,
            guestCount: (Math.abs(dayOffset) % 3) + 1,
            paymentMode: Math.abs(dayOffset) % 6 === 0 ? PaymentMode.UPI : PaymentMode.CASH,
            hostMessId: host.messId ?? undefined,
            ipAddress: "10.0.1.10",
            clock: createFixedClock(new Date(sched.windowStartUtc.getTime() + 20 * 60 * 1000)),
          });
        }
      }
    }

    // Ensure MealSnapshots & build QR Passes after cut-off
    const passesToCreate: Array<{
      studentId: string;
      mealDate: string;
      mealType: MealType;
      code: string;
      secret: string;
      status: QrPassStatus;
      serveMethod: ServeMethod | null;
      servedAt: Date | null;
      servedById: string | null;
      manualReason: string | null;
      issuedAt: Date;
    }> = [];

    for (let mIdx = 0; mIdx < meals.length; mIdx++) {
      const mealType = meals[mIdx]!;
      const schedule = await getMealScheduleForDate(mealDate, mealType);
      const isBeforeCutoff = dayOffset === 0 && now.getTime() < schedule.cutoffUtc.getTime();
      if (isBeforeCutoff) continue;

      const snapshotClock =
        dayOffset < 0
          ? new Date(schedule.windowEndUtc.getTime() + 60_000)
          : new Date(Math.min(now.getTime(), schedule.cutoffUtc.getTime() + 60_000));
      await getMealCountsAndEnsureSnapshot(mealDate, mealType, snapshotClock);

      const inProgress =
        dayOffset === 0 &&
        now.getTime() >= schedule.windowStartUtc.getTime() &&
        now.getTime() <= schedule.windowEndUtc.getTime();
      const postCutoffPreWindow =
        dayOffset === 0 &&
        now.getTime() >= schedule.cutoffUtc.getTime() &&
        now.getTime() < schedule.windowStartUtc.getTime();

      for (let rIdx = 0; rIdx < approvedRuntimes.length; rIdx++) {
        const rt = approvedRuntimes[rIdx]!;
        if (!rt.startDate || !rt.endDate) continue;
        if (rt.suspendedIstDate && mealDate >= rt.suspendedIstDate) continue;
        const graceEnd = addIstDays(rt.endDate, 5);
        if (mealDate < rt.startDate || mealDate > graceEnd) continue;

        const key = `${rt.profileId}:${mealDate}:${mealType}`;
        if (cancelledSet.has(key)) continue;

        const issuedAt = new Date(schedule.cutoffUtc.getTime() + (5 + (rIdx % 25)) * 60 * 1000);
        if (dayOffset === 0 && issuedAt.getTime() > now.getTime()) {
          // Ensure issuedAt is never in the future when cut-off just passed
          issuedAt.setTime(schedule.cutoffUtc.getTime() + 1000);
        }

        const roll = (Math.abs(dayOffset) * 17 + rIdx * 11 + mIdx * 5) % 100;

        if (postCutoffPreWindow) {
          passesToCreate.push({
            studentId: rt.profileId,
            mealDate,
            mealType,
            code: generateOpaqueToken(12),
            secret: generateOpaqueToken(24),
            status: QrPassStatus.ISSUED,
            serveMethod: null,
            servedAt: null,
            servedById: null,
            manualReason: null,
            issuedAt,
          });
        } else if (inProgress) {
          const servedYet =
            rIdx % 2 === 0 && schedule.windowStartUtc.getTime() + 60_000 <= now.getTime();
          const servedAt = servedYet
            ? new Date(
                Math.min(
                  now.getTime() - 10_000,
                  schedule.windowStartUtc.getTime() + ((rIdx % 20) + 1) * 60 * 1000
                )
              )
            : null;
          passesToCreate.push({
            studentId: rt.profileId,
            mealDate,
            mealType,
            code: generateOpaqueToken(12),
            secret: generateOpaqueToken(24),
            status: servedYet ? QrPassStatus.SERVED : QrPassStatus.ISSUED,
            serveMethod: servedYet ? ServeMethod.SCAN : null,
            servedAt,
            servedById: servedYet ? admin1.id : null,
            manualReason: null,
            issuedAt,
          });
        } else {
          // Completed meal window (past 29 days OR earlier meal today)
          // ~88% SERVED, ~9% NO_SHOW, ~3% REVOKED (paired with admin late-cancel)
          if (roll < 3 && dayOffset < -1 && rIdx >= 22 && !adminLateCancelSet.has(key)) {
            adminLateCancelSet.add(key);
            const lateCancelAt = new Date(schedule.cutoffUtc.getTime() + 45 * 60 * 1000);
            await prisma.cancellation.create({
              data: {
                studentId: rt.profileId,
                mealDate,
                mealType,
                status: CancellationStatus.CANCELLED,
                refundPaise: 4000,
                cancelledAt: lateCancelAt,
                isAdminAction: true,
                adminId: admin1.id,
                reason: "Admin late medical leave override",
              },
            });
            passesToCreate.push({
              studentId: rt.profileId,
              mealDate,
              mealType,
              code: generateOpaqueToken(12),
              secret: generateOpaqueToken(24),
              status: QrPassStatus.REVOKED,
              serveMethod: null,
              servedAt: null,
              servedById: null,
              manualReason: null,
              issuedAt,
            });
          } else if (roll < 12) {
            passesToCreate.push({
              studentId: rt.profileId,
              mealDate,
              mealType,
              code: generateOpaqueToken(12),
              secret: generateOpaqueToken(24),
              status: QrPassStatus.NO_SHOW,
              serveMethod: null,
              servedAt: null,
              servedById: null,
              manualReason: null,
              issuedAt,
            });
          } else {
            const isManual = roll >= 90;
            const spanMs = Math.max(
              60_000,
              schedule.windowEndUtc.getTime() - schedule.windowStartUtc.getTime() - 120_000
            );
            const servedAt = new Date(
              schedule.windowStartUtc.getTime() +
                60_000 +
                ((rIdx * 137_000 + mIdx * 43_000) % spanMs)
            );
            passesToCreate.push({
              studentId: rt.profileId,
              mealDate,
              mealType,
              code: generateOpaqueToken(12),
              secret: generateOpaqueToken(24),
              status: QrPassStatus.SERVED,
              serveMethod: isManual ? ServeMethod.MANUAL : ServeMethod.SCAN,
              servedAt,
              servedById: rIdx % 4 === 0 ? admin2.id : admin1.id,
              manualReason: isManual
                ? "Phone battery drained at counter — verified physical ID card"
                : null,
              issuedAt,
            });
          }
        }
      }
    }

    if (passesToCreate.length > 0) {
      await prisma.qrPass.createMany({
        data: passesToCreate,
        skipDuplicates: true,
      });
    }
  }

  // Record audit log samples for manual serves
  const manualPasses = await prisma.qrPass.findMany({
    where: { serveMethod: ServeMethod.MANUAL },
    take: 8,
    orderBy: { servedAt: "desc" },
  });
  for (const mp of manualPasses) {
    await prisma.auditLog.create({
      data: {
        actorId: mp.servedById ?? admin1.id,
        actorRole: Role.ADMIN,
        action: "SCANNER_MANUAL_SERVE",
        targetType: "QrPass",
        targetId: mp.id,
        afterJson: {
          mealDate: mp.mealDate,
          mealType: mp.mealType,
          reason: mp.manualReason,
        },
        ipAddress: "10.0.1.10",
        createdAt: mp.servedAt ?? now,
      },
    });
  }

  // 6. Seed 10 Complaints (7 read, 3 unread), 24 Ratings, 2 Settled Refunds, and Notifications
  const complaintSpecs = [
    [
      "Water cooler near Block A dining exit",
      "Left water cooler needs servicing before lunch.",
      true,
    ],
    [
      "Extra Jolada Rotti counter",
      "Please keep a second serving tray near row 2 during peak lunch.",
      true,
    ],
    ["Tea temperature in breakfast", "Tea flask #2 was lukewarm around 9:45 AM.", true],
    [
      "Fan speed in East Wing",
      "Ceiling fan #4 in the East Wing dining hall makes a rattling noise.",
      true,
    ],
    ["Handwash soap refill", "Main washbasin dispenser ran empty after 2:15 PM.", true],
    ["Cutlery drying rack", "Spoons near entrance need a drier tray during monsoon.", true],
    [
      "Dinner chapati counter queue",
      "Opening both queues at 8:00 PM helps clear the rush faster.",
      true,
    ],
    [
      "Suggestion for Sunday breakfast",
      "Please include Pongal alongside Masala Dosa next week.",
      false,
    ],
    [
      "QR scanner glare near window",
      "Direct afternoon sun makes phone scanning slightly slow at gate 1.",
      false,
    ],
    [
      "Drinking water glass stand",
      "Additional steel tumbler stand needed near Block B side entrance.",
      false,
    ],
  ] as const;

  for (let cIdx = 0; cIdx < complaintSpecs.length; cIdx++) {
    const [subject, message, shouldMarkRead] = complaintSpecs[cIdx]!;
    const st = approvedRuntimes[(18 + cIdx * 2) % approvedRuntimes.length]!;
    const cClock = createFixedClock(
      istDateTimeToUtcDate(addIstDays(todayIst, -(12 - cIdx)), 14 * 60)
    );
    await submitComplaint({ userId: st.userId, subject, message, clock: cClock });
    if (shouldMarkRead) {
      const created = await prisma.complaint.findFirst({
        where: { studentId: st.profileId, subject },
        orderBy: { createdAt: "desc" },
      });
      if (created) {
        await markComplaintReadByAdmin(
          admin1.id,
          created.id,
          createFixedClock(istDateTimeToUtcDate(addIstDays(todayIst, -(11 - cIdx)), 16 * 60))
        );
      }
    }
  }

  // Ratings across recent 6 days
  for (let i = 0; i < 24; i++) {
    const st = approvedRuntimes[(16 + i) % approvedRuntimes.length]!;
    const mealDate = addIstDays(todayIst, -(1 + (i % 6)));
    if (st.startDate && st.endDate && mealDate >= st.startDate && mealDate <= st.endDate) {
      await submitMealRating({
        userId: st.userId,
        mealDate,
        mealType: meals[i % 3]!,
        score: i % 5 === 0 ? 4 : 5,
        comment:
          i % 3 === 0
            ? "Jolada rotti & ennegayi were fresh and authentic"
            : i % 3 === 1
              ? "Fast QR scanning and warm sambar"
              : "Clean dining hall and good veg variety",
        clock: createFixedClock(istDateTimeToUtcDate(mealDate, 21 * 60)),
      });
    }
  }

  // Settle 2 expired students' cancellation refunds via real service (so /admin/refunds shows both PENDING & REFUNDED)
  const expiredWithCredits = approvedRuntimes
    .filter((r) => r.spec.bucket === "EXPIRED")
    .slice(0, 2);
  for (let eIdx = 0; eIdx < expiredWithCredits.length; eIdx++) {
    const expRt = expiredWithCredits[eIdx]!;
    const hasCancel = await prisma.cancellation.count({
      where: { studentId: expRt.profileId, status: CancellationStatus.CANCELLED },
    });
    if (hasCancel > 0) {
      await markStudentRefundPaid({
        adminUserId: admin1.id,
        termId: term.id,
        studentProfileId: expRt.profileId,
        referenceNote: `UPI-REFUND-2026-${101 + eIdx}`,
        ipAddress: "10.0.1.10",
      });
    }
  }

  // Ensure unread admin registration notifications exist for the 3 pending students (and read ones for older events)
  await prisma.notification.deleteMany({
    where: { userId: { in: [admin1.id, admin2.id] }, type: "NEW_REGISTRATION" },
  });
  const pendingRuntimes = runtimes.filter(
    (r) => r.spec.bucket === "PENDING_OLD" || r.spec.bucket === "PENDING_RECENT"
  );
  for (const adm of [admin1, admin2]) {
    for (const pr of pendingRuntimes) {
      await prisma.notification.create({
        data: {
          userId: adm.id,
          type: "NEW_REGISTRATION",
          title: "New registration request",
          body: `${pr.spec.name} (${pr.spec.usn}) registered and awaits approval.`,
          payloadJson: {
            studentProfileId: pr.profileId,
            studentName: pr.spec.name,
            usn: pr.spec.usn,
          },
          channel: "IN_APP",
          readAt: null,
          createdAt:
            pr.spec.bucket === "PENDING_OLD"
              ? new Date(now.getTime() - 36 * 60 * 60 * 1000)
              : new Date(now.getTime() - 35 * 60 * 1000),
        },
      });
    }
    await prisma.notification.create({
      data: {
        userId: adm.id,
        type: "GENERAL",
        title: "Daily Menu Published",
        body: "North Karnataka veg cycle & weekend specials are live for the next 14 days.",
        channel: "IN_APP",
        readAt: new Date(now.getTime() - 12 * 60 * 60 * 1000),
        createdAt: new Date(now.getTime() - 24 * 60 * 60 * 1000),
      },
    });
  }

  const credentialsFile = await writeLocalCredentialsFile(
    rootDir,
    primaryAdminEmail,
    primaryAdminPassword,
    todayIst
  );

  return {
    alreadySeeded: false,
    studentsSeeded: runtimes.length,
    approvedWithMessId: approvedRuntimes.length,
    photosGenerated,
    termId: term.id,
    credentialsFile,
  };
}

async function main() {
  loadLocalEnvForCli();
  const skipPhotos = process.argv.includes("--skip-photos");
  const prisma = new PrismaClient();
  try {
    const summary = await seedDemoDataset(prisma, { skipPhotos });
    console.info("Demo dataset seeded:", summary);
    console.info(
      `Admin logins written to ${summary.credentialsFile} (primary: ${(process.env.ADMIN_SEED_EMAIL ?? "admin@example.edu").toLowerCase()}, secondary: ${SECOND_ADMIN_EMAIL})`
    );
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error("Demo seed failed:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
