import { MealType, PlanType } from "@prisma/client";
import sharp from "sharp";
import { processStudentPhoto, storeStudentPhotos } from "../src/lib/storage/photo";

export type DemoStudentBucket =
  | "PENDING_OLD"
  | "PENDING_RECENT"
  | "REJECTED"
  | "SUSPENDED"
  | "EXPIRED"
  | "GRACE"
  | "ACTIVE_EXPIRING"
  | "ACTIVE";

export interface DemoStudentSpec {
  index: number;
  name: string;
  email: string;
  usn: string;
  room: string;
  phone: string;
  bucket: DemoStudentBucket;
  planType?: PlanType;
  /** Signed days relative to todayIst for subscription end (used for EXPIRED/GRACE/ACTIVE_EXPIRING) or start */
  targetEndOffsetDays?: number;
  targetStartOffsetDays?: number;
  reason?: string;
}

const STUDENT_NAMES: Array<[string, string]> = [
  ["Aarav", "Kulkarni"], // 0 PENDING_OLD
  ["Diya", "Deshmukh"], // 1 PENDING_RECENT
  ["Rohan", "Patil"], // 2 PENDING_RECENT
  ["Ananya", "Hegde"], // 3 REJECTED
  ["Karthik", "Joshi"], // 4 REJECTED
  ["Sneha", "Bhat"], // 5 SUSPENDED
  ["Vikram", "Rao"], // 6 SUSPENDED
  ["Pooja", "Nadkarni"], // 7 EXPIRED
  ["Pranav", "Shetty"], // 8 EXPIRED
  ["Meera", "Gowda"], // 9 EXPIRED
  ["Siddharth", "Kamath"], // 10 EXPIRED
  ["Niharika", "Pai"], // 11 GRACE
  ["Aditya", "Nambiar"], // 12 GRACE
  ["Tanvi", "Kamat"], // 13 GRACE
  ["Nikhil", "Verma"], // 14 GRACE
  ["Shruti", "Menon"], // 15 GRACE
  ["Harish", "Reddy"], // 16 ACTIVE_EXPIRING
  ["Kavya", "Shenoy"], // 17 ACTIVE_EXPIRING
  ["Arjun", "Iyer"], // 18 ACTIVE_EXPIRING
  ["Bhavana", "Desai"], // 19 ACTIVE_EXPIRING
  ["Chetan", "Angadi"], // 20 ACTIVE_EXPIRING
  ["Divya", "Hiremath"], // 21 ACTIVE_EXPIRING
  ["Eshwar", "Chavan"], // 22 ACTIVE (MONTHLY)
  ["Gauri", "Pawar"], // 23 ACTIVE (MONTHLY)
  ["Ishaan", "Malik"], // 24 ACTIVE (MONTHLY)
  ["Janhavi", "Shinde"], // 25 ACTIVE (MONTHLY)
  ["Kiran", "Belgaum"], // 26 ACTIVE (MONTHLY)
  ["Lakshmi", "Upadhyay"], // 27 ACTIVE (SEMESTER)
  ["Manoj", "Savadi"], // 28 ACTIVE (SEMESTER)
  ["Nandini", "Mathad"], // 29 ACTIVE (SEMESTER)
  ["Omkar", "Biradar"], // 30 ACTIVE (SEMESTER)
  ["Pallavi", "Kamble"], // 31 ACTIVE (SEMESTER)
  ["Raghav", "Shet"], // 32 ACTIVE (SEMESTER)
  ["Sahana", "Murthy"], // 33 ACTIVE (SEMESTER)
  ["Tejas", "Karanth"], // 34 ACTIVE (SEMESTER)
  ["Uday", "Pujari"], // 35 ACTIVE (SEMESTER)
  ["Vaishnavi", "Tatti"], // 36 ACTIVE (SEMESTER)
  ["Yash", "Bagalkot"], // 37 ACTIVE (SEMESTER)
  ["Zoya", "Mulla"], // 38 ACTIVE (SEMESTER)
  ["Abhishek", "Halemani"], // 39 ACTIVE (SEMESTER)
  ["Chaitra", "Hugar"], // 40 ACTIVE (SEMESTER)
  ["Darshan", "Meti"], // 41 ACTIVE (SEMESTER)
  ["Fathima", "Kazi"], // 42 ACTIVE (SEMESTER)
  ["Ganesh", "Kori"], // 43 ACTIVE (SEMESTER)
  ["Hema", "Yadav"], // 44 ACTIVE (SEMESTER)
  ["Keshav", "Pattar"], // 45 ACTIVE (YEAR)
  ["Madhuri", "Naik"], // 46 ACTIVE (YEAR)
  ["Naveen", "Badiger"], // 47 ACTIVE (YEAR)
  ["Priya", "Jadhav"], // 48 ACTIVE (YEAR)
  ["Suresh", "Kulkarni"], // 49 ACTIVE (YEAR)
];

const YEARS = ["22", "23", "24", "25"] as const;
const BRANCHES = ["CS", "EC", "ME", "CV", "EE", "IS", "AI"] as const;
const BLOCKS = ["A", "B", "C", "D"] as const;
const PHONE_PREFIXES = ["9", "8", "7", "6"] as const;

export const DEMO_STUDENTS: DemoStudentSpec[] = STUDENT_NAMES.map(([first, last], i) => {
  const year = YEARS[i % YEARS.length]!;
  const branch = BRANCHES[i % BRANCHES.length]!;
  const roll = String(i + 1).padStart(3, "0");
  const usn = `2BA${year}${branch}${roll}`;

  const block = BLOCKS[i % BLOCKS.length]!;
  const floor = (i % 4) + 1;
  const roomNum = String((i % 20) + 1).padStart(2, "0");
  const room = `${block}-${floor}${roomNum}`; // e.g. A-101 .. D-420

  const prefix = PHONE_PREFIXES[i % PHONE_PREFIXES.length]!;
  const phone = `${prefix}0123${String(40000 + i).slice(-5)}`;
  const email = `${first.toLowerCase()}.${last.toLowerCase()}${i === 49 ? "2" : ""}@students.example.com`;
  const name = `${first} ${last}`;

  if (i === 0) {
    return { index: i, name, email, usn, room, phone, bucket: "PENDING_OLD" };
  }
  if (i <= 2) {
    return { index: i, name, email, usn, room, phone, bucket: "PENDING_RECENT" };
  }
  if (i === 3) {
    return {
      index: i,
      name,
      email,
      usn,
      room,
      phone,
      bucket: "REJECTED",
      reason: "Payment not received",
    };
  }
  if (i === 4) {
    return {
      index: i,
      name,
      email,
      usn,
      room,
      phone,
      bucket: "REJECTED",
      reason: "Photo unclear, please re-apply",
    };
  }
  if (i === 5 || i === 6) {
    return {
      index: i,
      name,
      email,
      usn,
      room,
      phone,
      bucket: "SUSPENDED",
      planType: PlanType.MONTHLY,
      targetStartOffsetDays: i === 5 ? -26 : -24,
      reason:
        i === 5 ? "Repeated dining hall rule violation" : "Pending disciplinary committee review",
    };
  }
  if (i >= 7 && i <= 10) {
    const endOffsets = [-7, -8, -10, -12];
    return {
      index: i,
      name,
      email,
      usn,
      room,
      phone,
      bucket: "EXPIRED",
      planType: PlanType.MONTHLY,
      targetEndOffsetDays: endOffsets[i - 7],
    };
  }
  if (i >= 11 && i <= 15) {
    const graceEndOffsets = [-1, -2, -3, -4, -5];
    return {
      index: i,
      name,
      email,
      usn,
      room,
      phone,
      bucket: "GRACE",
      planType: PlanType.MONTHLY,
      targetEndOffsetDays: graceEndOffsets[i - 11],
    };
  }
  if (i >= 16 && i <= 21) {
    const expOffsets = [1, 2, 3, 4, 5, 5];
    return {
      index: i,
      name,
      email,
      usn,
      room,
      phone,
      bucket: "ACTIVE_EXPIRING",
      planType: PlanType.MONTHLY,
      targetEndOffsetDays: expOffsets[i - 16],
    };
  }
  if (i >= 22 && i <= 26) {
    return {
      index: i,
      name,
      email,
      usn,
      room,
      phone,
      bucket: "ACTIVE",
      planType: PlanType.MONTHLY,
      targetStartOffsetDays: -(20 - (i - 22) * 3),
    };
  }
  if (i >= 27 && i <= 44) {
    return {
      index: i,
      name,
      email,
      usn,
      room,
      phone,
      bucket: "ACTIVE",
      planType: PlanType.SEMESTER,
      targetStartOffsetDays: -(45 + (i - 27) * 4),
    };
  }
  return {
    index: i,
    name,
    email,
    usn,
    room,
    phone,
    bucket: "ACTIVE",
    planType: PlanType.YEAR,
    targetStartOffsetDays: -(90 + (i - 45) * 10),
  };
});

export const WEEKLY_NORTH_KARNATAKA_MENU: Array<{
  dayOfWeek: number;
  mealType: MealType;
  dishes: string[];
}> = [
  // Sunday (Weekend Specials)
  {
    dayOfWeek: 0,
    mealType: MealType.BREAKFAST,
    dishes: ["Masala Dosa", "Vada", "Sambar", "Coconut Chutney"],
  },
  {
    dayOfWeek: 0,
    mealType: MealType.LUNCH,
    dishes: ["Jolada Rotti", "Ennegayi", "Veg Pulao", "Poha Holige", "Buttermilk"],
  },
  {
    dayOfWeek: 0,
    mealType: MealType.DINNER,
    dishes: ["Chapati", "Paneer Butter Masala", "Jeera Rice", "Dal Fry"],
  },
  // Monday
  {
    dayOfWeek: 1,
    mealType: MealType.BREAKFAST,
    dishes: ["Idli", "Vada", "Sambar", "Red Chutney"],
  },
  {
    dayOfWeek: 1,
    mealType: MealType.LUNCH,
    dishes: ["Jolada Rotti", "Badanekayi Palya", "Steamed Rice", "Dal Fry"],
  },
  {
    dayOfWeek: 1,
    mealType: MealType.DINNER,
    dishes: ["Chapati", "Mixed Veg Curry", "Steamed Rice", "Rasam"],
  },
  // Tuesday
  {
    dayOfWeek: 2,
    mealType: MealType.BREAKFAST,
    dishes: ["Upma", "Kesari Bath", "Coconut Chutney", "Tea"],
  },
  {
    dayOfWeek: 2,
    mealType: MealType.LUNCH,
    dishes: ["Chapati", "Rajma Masala", "Vegetable Pulao", "Curd Rice"],
  },
  {
    dayOfWeek: 2,
    mealType: MealType.DINNER,
    dishes: ["Jolada Rotti", "Shenga Chutney Pudi", "Rice", "Sambar"],
  },
  // Wednesday
  {
    dayOfWeek: 3,
    mealType: MealType.BREAKFAST,
    dishes: ["Shavige Bath", "Bread Jam", "Tea"],
  },
  {
    dayOfWeek: 3,
    mealType: MealType.LUNCH,
    dishes: ["Jolada Rotti", "Ennegayi", "Rice", "Sambar", "Kosambari"],
  },
  {
    dayOfWeek: 3,
    mealType: MealType.DINNER,
    dishes: ["Chapati", "Palak Paneer", "Jeera Rice", "Moong Dal"],
  },
  // Thursday
  {
    dayOfWeek: 4,
    mealType: MealType.BREAKFAST,
    dishes: ["Puri", "Aloo Bhaji", "Chutney", "Tea"],
  },
  {
    dayOfWeek: 4,
    mealType: MealType.LUNCH,
    dishes: ["Bisibele Bath", "Chapati", "Mixed Veg Curry", "Papad"],
  },
  {
    dayOfWeek: 4,
    mealType: MealType.DINNER,
    dishes: ["Jolada Rotti", "Dal Tadka", "Vegetable Khichdi", "Curd"],
  },
  // Friday
  {
    dayOfWeek: 5,
    mealType: MealType.BREAKFAST,
    dishes: ["Set Dosa", "Vegetable Kurma", "Coconut Chutney"],
  },
  {
    dayOfWeek: 5,
    mealType: MealType.LUNCH,
    dishes: ["Jolada Rotti", "Jhunka", "Steamed Rice", "Rasam", "Curd Rice"],
  },
  {
    dayOfWeek: 5,
    mealType: MealType.DINNER,
    dishes: ["Chapati", "Chana Masala", "Vegetable Pulao", "Raita"],
  },
  // Saturday (Weekend Special Dinner)
  {
    dayOfWeek: 6,
    mealType: MealType.BREAKFAST,
    dishes: ["Onion Uttapa", "Sambar", "Pudina Chutney"],
  },
  {
    dayOfWeek: 6,
    mealType: MealType.LUNCH,
    dishes: ["Puri", "Mixed Veg Kurma", "Steamed Rice", "Dal Fry"],
  },
  {
    dayOfWeek: 6,
    mealType: MealType.DINNER,
    dishes: ["Jolada Rotti", "Ennegayi", "Khichdi", "Mysore Pak"],
  },
];

export const CYCLE_NORTH_KARNATAKA_MENU: Array<{
  dayIndex: number;
  mealType: MealType;
  dishes: string[];
}> = WEEKLY_NORTH_KARNATAKA_MENU.map((item) => ({
  dayIndex: item.dayOfWeek,
  mealType: item.mealType,
  dishes: item.dishes,
}));

const AVATAR_COLORS = [
  "#B50E2B",
  "#1D4ED8",
  "#15803D",
  "#B45309",
  "#6D28D9",
  "#0F766E",
  "#BE185D",
  "#374151",
  "#4338CA",
  "#0369A1",
];

function escapeXml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "MM";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0]!}${parts[parts.length - 1]![0]!}`.toUpperCase();
}

export async function renderInitialsAvatarBuffer(
  name: string,
  colorIndex: number,
  format: "jpeg" | "png" = "jpeg"
): Promise<Buffer> {
  const bg = AVATAR_COLORS[colorIndex % AVATAR_COLORS.length]!;
  const initials = escapeXml(getInitials(name));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240">
    <rect width="240" height="240" rx="28" fill="${bg}"/>
    <circle cx="120" cy="120" r="96" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="4"/>
    <text x="120" y="138" font-family="Arial, Helvetica, sans-serif" font-size="84" font-weight="700" fill="#FFFFFF" text-anchor="middle">${initials}</text>
  </svg>`;

  const pipeline = sharp(Buffer.from(svg));
  return format === "png" ? pipeline.png().toBuffer() : pipeline.jpeg({ quality: 84 }).toBuffer();
}

export async function createAndStoreDemoAvatar(name: string, index: number) {
  const raw = await renderInitialsAvatarBuffer(name, index, "jpeg");
  const processed = await processStudentPhoto(raw);
  return storeStudentPhotos(processed);
}
