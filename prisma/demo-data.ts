import { PlanType } from "@prisma/client";
import sharp from "sharp";
import { processStudentPhoto, storeStudentPhotos } from "../src/lib/storage/photo";

export type DemoStudentBucket =
  | "PENDING_OLD"
  | "PENDING_RECENT"
  | "REJECTED"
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

// 50 realistic fictional Indian students:
// - 0..34  (35): APPROVED (23 active, 4 active expiring <=5d, 4 in grace, 4 expired past grace)
// - 35..44 (10): PENDING (3 >24h old, 7 recent)
// - 45..49  (5): REJECTED (with explicit reasons)
const STUDENT_NAMES: Array<[string, string]> = [
  // 0..4: ACTIVE YEAR (5)
  ["Aarav", "Patil"], // 0 - 2BA23CS001 (matches prompt example)
  ["Lakshmi", "Upadhyay"], // 1
  ["Madhuri", "Naik"], // 2
  ["Naveen", "Badiger"], // 3
  ["Suresh", "Kulkarni"], // 4
  // 5..17: ACTIVE SEMESTER (13)
  ["Manoj", "Savadi"], // 5
  ["Nandini", "Mathad"], // 6
  ["Omkar", "Biradar"], // 7
  ["Pallavi", "Kamble"], // 8
  ["Raghav", "Shet"], // 9
  ["Sahana", "Murthy"], // 10
  ["Tejas", "Karanth"], // 11
  ["Uday", "Pujari"], // 12
  ["Vaishnavi", "Tatti"], // 13
  ["Yash", "Bagalkot"], // 14
  ["Zoya", "Mulla"], // 15
  ["Abhishek", "Halemani"], // 16
  ["Chaitra", "Hugar"], // 17
  // 18..22: ACTIVE MONTHLY (5)
  ["Darshan", "Meti"], // 18
  ["Eshwar", "Chavan"], // 19
  ["Gauri", "Pawar"], // 20
  ["Ishaan", "Malik"], // 21
  ["Janhavi", "Shinde"], // 22
  // 23..26: ACTIVE_EXPIRING within 5 days MONTHLY (4)
  ["Harish", "Reddy"], // 23
  ["Kavya", "Shenoy"], // 24
  ["Arjun", "Iyer"], // 25
  ["Bhavana", "Desai"], // 26
  // 27..30: GRACE MONTHLY (4)
  ["Niharika", "Pai"], // 27
  ["Aditya", "Nambiar"], // 28
  ["Tanvi", "Kamat"], // 29
  ["Nikhil", "Verma"], // 30
  // 31..34: EXPIRED past grace MONTHLY (4)
  ["Pooja", "Nadkarni"], // 31
  ["Pranav", "Shetty"], // 32
  ["Meera", "Gowda"], // 33
  ["Siddharth", "Kamath"], // 34
  // 35..37: PENDING_OLD >24h (3)
  ["Diya", "Deshmukh"], // 35
  ["Rohan", "Joshi"], // 36
  ["Sneha", "Bhat"], // 37
  // 38..44: PENDING_RECENT (7)
  ["Vikram", "Rao"], // 38
  ["Fathima", "Kazi"], // 39
  ["Ganesh", "Kori"], // 40
  ["Hema", "Yadav"], // 41
  ["Keshav", "Pattar"], // 42
  ["Priya", "Jadhav"], // 43
  ["Shruti", "Menon"], // 44
  // 45..49: REJECTED (5)
  ["Ananya", "Hegde"], // 45
  ["Karthik", "Angadi"], // 46
  ["Chetan", "Hiremath"], // 47
  ["Divya", "Belgaum"], // 48
  ["Kiran", "Choudhary"], // 49
];

const YEARS = ["23", "24", "25", "22"] as const;
const BRANCHES = ["CS", "EC", "ME", "CV", "EE", "IS", "AI"] as const;
const BLOCKS = ["A", "B", "C", "D"] as const;

const REJECTION_REASONS = [
  "Payment not received by mess office",
  "Uploaded photo unclear — please re-apply with a clear front-facing photo",
  "Hostel room allotment could not be verified with warden list",
  "Duplicate UPI reference number submitted — please re-apply",
  "Incorrect USN entered during registration — verify ID card and resubmit",
] as const;

export const DEMO_STUDENTS: DemoStudentSpec[] = STUDENT_NAMES.map(([first, last], i) => {
  const year = i === 0 ? "23" : YEARS[i % YEARS.length]!;
  const branch = i === 0 ? "CS" : BRANCHES[i % BRANCHES.length]!;
  const roll = String(i + 1).padStart(3, "0");
  const usn = `2BA${year}${branch}${roll}`;

  const block = BLOCKS[i % BLOCKS.length]!;
  const floor = (i % 4) + 1;
  const roomNum = String((i % 20) + 1).padStart(2, "0");
  const room = `${block}-${floor}${roomNum}`;

  // Strictly synthetic non-dialable fictional test numbers: 9000000001 .. 9000000050
  const phone = `9${String(i + 1).padStart(9, "0")}`;
  const email = `${first.toLowerCase()}.${last.toLowerCase()}@example.com`;
  const name = `${first} ${last}`;

  if (i <= 4) {
    return {
      index: i,
      name,
      email,
      usn,
      room,
      phone,
      bucket: "ACTIVE",
      planType: PlanType.YEAR,
      targetStartOffsetDays: -(90 + i * 10),
    };
  }
  if (i <= 17) {
    return {
      index: i,
      name,
      email,
      usn,
      room,
      phone,
      bucket: "ACTIVE",
      planType: PlanType.SEMESTER,
      targetStartOffsetDays: -(45 + (i - 5) * 3),
    };
  }
  if (i <= 22) {
    return {
      index: i,
      name,
      email,
      usn,
      room,
      phone,
      bucket: "ACTIVE",
      planType: PlanType.MONTHLY,
      targetStartOffsetDays: -(20 - (i - 18) * 3),
    };
  }
  if (i <= 26) {
    const expOffsets = [1, 2, 3, 5];
    return {
      index: i,
      name,
      email,
      usn,
      room,
      phone,
      bucket: "ACTIVE_EXPIRING",
      planType: PlanType.MONTHLY,
      targetEndOffsetDays: expOffsets[i - 23],
    };
  }
  if (i <= 30) {
    const graceEndOffsets = [-1, -2, -3, -4];
    return {
      index: i,
      name,
      email,
      usn,
      room,
      phone,
      bucket: "GRACE",
      planType: PlanType.MONTHLY,
      targetEndOffsetDays: graceEndOffsets[i - 27],
    };
  }
  if (i <= 34) {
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
      targetEndOffsetDays: endOffsets[i - 31],
    };
  }
  if (i <= 37) {
    return { index: i, name, email, usn, room, phone, bucket: "PENDING_OLD" };
  }
  if (i <= 44) {
    return { index: i, name, email, usn, room, phone, bucket: "PENDING_RECENT" };
  }
  return {
    index: i,
    name,
    email,
    usn,
    room,
    phone,
    bucket: "REJECTED",
    reason: REJECTION_REASONS[i - 45]!,
  };
});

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
