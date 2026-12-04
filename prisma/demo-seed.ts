import {
  ApprovalStatus,
  CancellationStatus,
  MealType,
  PaymentMode,
  PlanType,
  PrismaClient,
  QrPassStatus,
  Role,
  ServeMethod,
} from "@prisma/client";
import sharp from "sharp";
import { generateOpaqueToken, hashPassword, encryptPhone } from "../src/lib/security/crypto";
import { processStudentPhoto, storeStudentPhotos } from "../src/lib/storage/photo";
import { addIstDays, istDateTimeToUtcDate, toIstDateString } from "../src/lib/time/ist";
import { normalizeDishList } from "../src/services/menu.service";

const DUMMY_STUDENTS = [
  {
    name: "Aarav Nair",
    usn: "1MS23CS001",
    room: "A-101",
    status: "APPROVED" as const,
    offsetDays: -25,
  },
  {
    name: "Diya Kulkarni",
    usn: "1MS23CS002",
    room: "A-102",
    status: "APPROVED" as const,
    offsetDays: -28,
  },
  {
    name: "Rohan Deshmukh",
    usn: "1MS23CS003",
    room: "A-103",
    status: "APPROVED" as const,
    offsetDays: -20,
  },
  {
    name: "Sneha Reddy",
    usn: "1MS23CS004",
    room: "B-201",
    status: "APPROVED" as const,
    offsetDays: -27,
  },
  {
    name: "Karthik Gowda",
    usn: "1MS23CS005",
    room: "B-202",
    status: "APPROVED" as const,
    offsetDays: -29,
  },
  {
    name: "Meera Iyer",
    usn: "1MS23CS006",
    room: "B-203",
    status: "APPROVED" as const,
    offsetDays: -15,
  },
  {
    name: "Vikram Joshi",
    usn: "1MS23CS007",
    room: "C-301",
    status: "APPROVED" as const,
    offsetDays: -18,
  },
  {
    name: "Ananya Menon",
    usn: "1MS23CS008",
    room: "C-302",
    status: "APPROVED" as const,
    offsetDays: -12,
  },
  {
    name: "Pranav Patil",
    usn: "1MS23CS009",
    room: "C-303",
    status: "GRACE" as const,
    offsetDays: -32,
  },
  {
    name: "Pooja Hegde",
    usn: "1MS23CS010",
    room: "D-104",
    status: "EXPIRING_SOON" as const,
    offsetDays: -27,
  },
  {
    name: "Aditya Rao",
    usn: "1MS23CS011",
    room: "D-105",
    status: "APPROVED" as const,
    offsetDays: -22,
  },
  {
    name: "Niharika Bhat",
    usn: "1MS23CS012",
    room: "D-204",
    status: "PENDING_OLD" as const,
    offsetDays: -2,
  },
  {
    name: "Siddharth Kamath",
    usn: "1MS23CS013",
    room: "E-101",
    status: "PENDING_NEW" as const,
    offsetDays: 0,
  },
  {
    name: "Tanvi Shetty",
    usn: "1MS23CS014",
    room: "E-102",
    status: "REJECTED" as const,
    offsetDays: -5,
  },
  {
    name: "Nikhil Verma",
    usn: "1MS23CS015",
    room: "E-103",
    status: "SUSPENDED" as const,
    offsetDays: -24,
  },
];

const WEEKLY_VEG_MENU: Array<{ dayOfWeek: number; mealType: MealType; dishes: string[] }> = [
  {
    dayOfWeek: 0,
    mealType: MealType.BREAKFAST,
    dishes: ["Masala Dosa", "Sambar", "Coconut Chutney"],
  },
  {
    dayOfWeek: 0,
    mealType: MealType.LUNCH,
    dishes: ["Veg Pulao", "Paneer Butter Masala", "Raita"],
  },
  { dayOfWeek: 0, mealType: MealType.DINNER, dishes: ["Chapati", "Dal Makhani", "Jeera Rice"] },
  { dayOfWeek: 1, mealType: MealType.BREAKFAST, dishes: ["Idli", "Medu Vada", "Sambar"] },
  { dayOfWeek: 1, mealType: MealType.LUNCH, dishes: ["Steamed Rice", "Rajma Masala", "Aloo Gobi"] },
  { dayOfWeek: 1, mealType: MealType.DINNER, dishes: ["Phulka", "Palak Paneer", "Curd Rice"] },
  { dayOfWeek: 2, mealType: MealType.BREAKFAST, dishes: ["Poha", "Upma", "Tea"] },
  { dayOfWeek: 2, mealType: MealType.LUNCH, dishes: ["Bisibele Bath", "Poriyal", "Papad"] },
  { dayOfWeek: 2, mealType: MealType.DINNER, dishes: ["Chapati", "Chole", "Jeera Rice"] },
  { dayOfWeek: 3, mealType: MealType.BREAKFAST, dishes: ["Aloo Paratha", "Curd", "Pickle"] },
  { dayOfWeek: 3, mealType: MealType.LUNCH, dishes: ["Rice", "Sambar", "Bhindi Fry"] },
  { dayOfWeek: 3, mealType: MealType.DINNER, dishes: ["Roti", "Mix Veg Curry", "Dal Tadka"] },
  { dayOfWeek: 4, mealType: MealType.BREAKFAST, dishes: ["Set Dosa", "Vegetable Kurma"] },
  { dayOfWeek: 4, mealType: MealType.LUNCH, dishes: ["Lemon Rice", "Veg Kofta", "Rasam"] },
  { dayOfWeek: 4, mealType: MealType.DINNER, dishes: ["Chapati", "Matar Paneer", "Rice"] },
  { dayOfWeek: 5, mealType: MealType.BREAKFAST, dishes: ["Pongal", "Vada", "Chutney"] },
  { dayOfWeek: 5, mealType: MealType.LUNCH, dishes: ["Veg Biryani", "Mirchi Salan", "Raita"] },
  { dayOfWeek: 5, mealType: MealType.DINNER, dishes: ["Phulka", "Dal Fry", "Aloo Matar"] },
  { dayOfWeek: 6, mealType: MealType.BREAKFAST, dishes: ["Poori", "Aloo Bhaji", "Kesari Bath"] },
  { dayOfWeek: 6, mealType: MealType.LUNCH, dishes: ["Steamed Rice", "Kadai Paneer", "Dal"] },
  {
    dayOfWeek: 6,
    mealType: MealType.DINNER,
    dishes: ["Chapati", "Veg Fried Rice", "Gobi Manchurian"],
  },
];

async function generateSyntheticPhotos(count = 10) {
  const palette = [
    { r: 29, g: 133, b: 95 },
    { r: 37, g: 99, b: 235 },
    { r: 217, g: 119, b: 6 },
    { r: 124, g: 58, b: 237 },
    { r: 220, g: 38, b: 38 },
    { r: 13, g: 148, b: 136 },
    { r: 79, g: 70, b: 229 },
    { r: 180, g: 83, b: 9 },
    { r: 5, g: 150, b: 105 },
    { r: 190, g: 24, b: 93 },
  ];

  const paths: Array<{ thumbPath: string; fullPath: string }> = [];
  for (let i = 0; i < count; i++) {
    const bg = palette[i % palette.length]!;
    const raw = await sharp({
      create: { width: 240, height: 240, channels: 3, background: bg },
    })
      .jpeg({ quality: 85 })
      .toBuffer();
    const processed = await processStudentPhoto(raw);
    const stored = await storeStudentPhotos(processed);
    paths.push(stored);
  }
  return paths;
}

export async function seedDemoDataset(prisma: PrismaClient, now: Date = new Date()) {
  const todayIst = toIstDateString(now);
  const passwordHash = await hashPassword("DemoStudent123!");
  const adminHash = await hashPassword(process.env.ADMIN_SEED_PASSWORD ?? "ChangeMeStrongPass123!");

  // Ensure baseline admin, plans, meal_settings, term
  const admin = await prisma.user.upsert({
    where: { email: (process.env.ADMIN_SEED_EMAIL ?? "admin@example.edu").toLowerCase() },
    update: {},
    create: {
      email: (process.env.ADMIN_SEED_EMAIL ?? "admin@example.edu").toLowerCase(),
      name: "Mess Administrator",
      passwordHash: adminHash,
      role: Role.ADMIN,
      isActive: true,
      emailVerifiedAt: now,
    },
  });

  const monthlyPlan = await prisma.plan.upsert({
    where: { type: PlanType.MONTHLY },
    update: {},
    create: {
      type: PlanType.MONTHLY,
      name: "Monthly Mess Plan",
      durationDays: 30,
      feePaise: 300000,
      graceDays: 5,
    },
  });

  await prisma.plan.upsert({
    where: { type: PlanType.SEMESTER },
    update: {},
    create: {
      type: PlanType.SEMESTER,
      name: "Semester Mess Plan",
      durationDays: 150,
      feePaise: 1400000,
      graceDays: 5,
    },
  });

  await prisma.plan.upsert({
    where: { type: PlanType.YEAR },
    update: {},
    create: {
      type: PlanType.YEAR,
      name: "Annual Mess Plan",
      durationDays: 300,
      feePaise: 2600000,
      graceDays: 5,
    },
  });

  await prisma.mealSetting.upsert({
    where: { effectiveFrom: "2026-01-01" },
    update: {},
    create: {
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

  const termStart = addIstDays(todayIst, -30);
  const termEnd = addIstDays(todayIst, 60);
  const existingTerm = await prisma.term.findFirst({ where: { isActive: true } });
  const term =
    existingTerm ??
    (await prisma.term.create({
      data: {
        name: "Demo Academic Term",
        startDate: termStart,
        endDate: termEnd,
        isActive: true,
        createdById: admin.id,
      },
    }));

  // 7-day weekly veg templates + a couple daily overrides over 30 days
  for (const tpl of WEEKLY_VEG_MENU) {
    const norm = normalizeDishList(tpl.dishes);
    await prisma.menuTemplate.upsert({
      where: { dayOfWeek_mealType: { dayOfWeek: tpl.dayOfWeek, mealType: tpl.mealType } },
      update: { dishes: norm.displayDishes, normalizedDishes: norm.normalizedDishes },
      create: {
        dayOfWeek: tpl.dayOfWeek,
        mealType: tpl.mealType,
        dishes: norm.displayDishes,
        normalizedDishes: norm.normalizedDishes,
        updatedById: admin.id,
      },
    });
  }

  const specialNorm = normalizeDishList(["Special Mysore Pak", "Veg Pulao", "Paneer Tikka Masala"]);
  await prisma.menuItem.upsert({
    where: { mealDate_mealType: { mealDate: todayIst, mealType: MealType.LUNCH } },
    update: {},
    create: {
      mealDate: todayIst,
      mealType: MealType.LUNCH,
      dishes: specialNorm.displayDishes,
      normalizedDishes: specialNorm.normalizedDishes,
      updatedById: admin.id,
    },
  });

  // 10 synthetic photos reused across 15 dummy students
  const photoPool = await generateSyntheticPhotos(10);
  const approvedProfiles: Array<{ id: string; userId: string }> = [];

  for (let i = 0; i < DUMMY_STUDENTS.length; i++) {
    const s = DUMMY_STUDENTS[i]!;
    const photo = photoPool[i % photoPool.length]!;
    const email = `${s.usn.toLowerCase()}@demo.edu`;

    const existingUser = await prisma.user.findUnique({
      where: { email },
      include: { studentProfile: true },
    });
    if (existingUser) continue;

    const approvalStatus =
      s.status === "PENDING_OLD" || s.status === "PENDING_NEW"
        ? ApprovalStatus.PENDING
        : s.status === "REJECTED"
          ? ApprovalStatus.REJECTED
          : s.status === "SUSPENDED"
            ? ApprovalStatus.SUSPENDED
            : ApprovalStatus.APPROVED;

    const seqRows =
      approvalStatus === ApprovalStatus.APPROVED || approvalStatus === ApprovalStatus.SUSPENDED
        ? await prisma.$queryRaw<Array<{ nextval: bigint }>>`SELECT nextval('mess_id_seq')`
        : [];
    const messId =
      seqRows.length > 0 ? `MESS-${String(Number(seqRows[0]!.nextval)).padStart(4, "0")}` : null;

    const submittedAt =
      s.status === "PENDING_OLD"
        ? new Date(now.getTime() - 36 * 60 * 60 * 1000)
        : new Date(now.getTime() - 2 * 60 * 60 * 1000);

    const user = await prisma.user.create({
      data: {
        email,
        name: s.name,
        passwordHash,
        role: Role.STUDENT,
        isActive: true,
        emailVerifiedAt: now,
      },
    });

    const profile = await prisma.studentProfile.create({
      data: {
        userId: user.id,
        usn: s.usn,
        messId,
        roomNumber: s.room,
        phoneEncrypted: encryptPhone(`9876500${String(100 + i)}`),
        photoThumbPath: photo.thumbPath,
        photoFullPath: photo.fullPath,
        preferredPlanType: PlanType.MONTHLY,
        approvalStatus,
        rejectionReason:
          approvalStatus === ApprovalStatus.REJECTED ? "Demo rejection: blurred ID photo" : null,
        suspensionReason:
          approvalStatus === ApprovalStatus.SUSPENDED ? "Demo suspension: fee discrepancy" : null,
        consentAcceptedAt: now,
        submittedAt,
        reviewedById: approvalStatus === ApprovalStatus.PENDING ? null : admin.id,
        reviewedAt: approvalStatus === ApprovalStatus.PENDING ? null : now,
      },
    });

    if (approvalStatus === ApprovalStatus.APPROVED || approvalStatus === ApprovalStatus.SUSPENDED) {
      const startDate = addIstDays(todayIst, s.offsetDays);
      const endDate =
        s.status === "EXPIRING_SOON"
          ? addIstDays(todayIst, 3)
          : s.status === "GRACE"
            ? addIstDays(todayIst, -2)
            : addIstDays(startDate, 29);

      await prisma.subscription.create({
        data: {
          studentId: profile.id,
          planId: monthlyPlan.id,
          planType: PlanType.MONTHLY,
          amountPaidPaise: 300000,
          paymentMode: i % 2 === 0 ? PaymentMode.UPI : PaymentMode.CASH,
          referenceNote: `DEMO-RCPT-${i + 1}`,
          startDate,
          endDate,
          graceDays: 5,
          approvedById: admin.id,
        },
      });

      if (approvalStatus === ApprovalStatus.APPROVED) {
        approvedProfiles.push({ id: profile.id, userId: user.id });
      }
    }
  }

  // Generate 30 days of historical cancellations, QR passes, guests, ratings, complaints
  const meals = [MealType.BREAKFAST, MealType.LUNCH, MealType.DINNER];
  for (let dayOffset = -29; dayOffset <= 0; dayOffset++) {
    const mealDate = addIstDays(todayIst, dayOffset);
    for (let sIdx = 0; sIdx < approvedProfiles.length; sIdx++) {
      const st = approvedProfiles[sIdx]!;
      for (let mIdx = 0; mIdx < meals.length; mIdx++) {
        const mealType = meals[mIdx]!;
        const selector = (Math.abs(dayOffset) + sIdx + mIdx) % 9;

        if (selector === 0) {
          // Cancelled before cut-off
          const cancelledAt = istDateTimeToUtcDate(mealDate, 2 * 60);
          await prisma.cancellation.upsert({
            where: {
              studentId_mealDate_mealType: { studentId: st.id, mealDate, mealType },
            },
            update: {},
            create: {
              studentId: st.id,
              mealDate,
              mealType,
              status: CancellationStatus.CANCELLED,
              refundPaise: 4000,
              cancelledAt,
            },
          });
        } else if (dayOffset < 0) {
          const isNoShow = selector === 1;
          await prisma.qrPass.upsert({
            where: {
              studentId_mealDate_mealType: { studentId: st.id, mealDate, mealType },
            },
            update: {},
            create: {
              studentId: st.id,
              mealDate,
              mealType,
              code: generateOpaqueToken(12),
              secret: generateOpaqueToken(24),
              status: isNoShow ? QrPassStatus.NO_SHOW : QrPassStatus.SERVED,
              serveMethod: isNoShow ? null : ServeMethod.SCAN,
              servedAt: isNoShow
                ? null
                : istDateTimeToUtcDate(mealDate, mIdx === 0 ? 510 : mIdx === 1 ? 810 : 1230),
              servedById: isNoShow ? null : admin.id,
            },
          });
        }
      }
    }

    if (dayOffset % 4 === 0 && approvedProfiles.length > 0) {
      await prisma.guest.create({
        data: {
          hostStudentId: approvedProfiles[Math.abs(dayOffset) % approvedProfiles.length]!.id,
          mealDate,
          mealType: MealType.LUNCH,
          guestCount: 2,
          amountPaise: 12000,
          paymentMode: dayOffset % 8 === 0 ? PaymentMode.UPI : PaymentMode.CASH,
          isWalkIn: dayOffset % 8 !== 0,
          qrCodes: dayOffset % 8 === 0 ? [generateOpaqueToken(12), generateOpaqueToken(12)] : [],
          qrSecret: dayOffset % 8 === 0 ? generateOpaqueToken(24) : null,
          servedCount: 2,
          recordedById: admin.id,
        },
      });
    }
  }

  // Ratings & complaints sample
  for (let i = 0; i < Math.min(5, approvedProfiles.length); i++) {
    const st = approvedProfiles[i]!;
    await prisma.rating.upsert({
      where: {
        studentId_mealDate_mealType: {
          studentId: st.id,
          mealDate: addIstDays(todayIst, -1),
          mealType: MealType.LUNCH,
        },
      },
      update: {},
      create: {
        studentId: st.id,
        mealDate: addIstDays(todayIst, -1),
        mealType: MealType.LUNCH,
        score: i % 2 === 0 ? 5 : 4,
        comment: i % 2 === 0 ? "Good paneer gravy and hot rotis" : "Clean dining hall",
      },
    });
  }

  if (approvedProfiles[0]) {
    await prisma.complaint.create({
      data: {
        studentId: approvedProfiles[0].id,
        subject: "Water dispenser near entrance",
        message: "Please check the cooling on the left water dispenser during lunch.",
      },
    });
  }

  return {
    studentsSeeded: DUMMY_STUDENTS.length,
    photosGenerated: photoPool.length,
    termId: term.id,
  };
}

async function main() {
  const prisma = new PrismaClient();
  try {
    const summary = await seedDemoDataset(prisma);
    console.info("Demo dataset seeded:", summary);
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error("Demo seed failed:", err);
    process.exitCode = 1;
  });
}
