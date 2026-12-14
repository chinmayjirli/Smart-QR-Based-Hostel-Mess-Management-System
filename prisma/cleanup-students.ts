import fs from "node:fs/promises";
import path from "node:path";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { OtpPurpose, Prisma, PrismaClient, Role } from "@prisma/client";
import { assertDemoSeedAllowed } from "../src/lib/env";
import { loadLocalEnvForCli } from "./demo-env";

export interface StudentCleanupOptions {
  confirm?: boolean;
  env?: Record<string, string | undefined>;
  reason?: string;
}

export interface StudentCleanupResult {
  removed: {
    studentUsers: number;
    studentProfiles: number;
    subscriptions: number;
    cancellations: number;
    qrPasses: number;
    refunds: number;
    complaints: number;
    ratings: number;
    guests: number;
    mealSnapshots: number;
    notifications: number;
    otpCodes: number;
    trustedDevices: number;
    realtimeEvents: number;
  };
  preserved: {
    adminUsers: number;
    plans: number;
    mealSettings: number;
    terms: number;
    menuItems: number;
    menuCycles: number;
  };
}

const STUDENT_ENTITY_TYPES = [
  "StudentProfile",
  "QrPass",
  "Cancellation",
  "Complaint",
  "Rating",
  "Refund",
  "Guest",
  "Subscription",
];

const STUDENT_ADMIN_NOTIFICATION_TYPES = [
  "NEW_REGISTRATION",
  "NEW_COMPLAINT",
  "MEAL_CANCELLED",
  "GUEST_BOOKING",
];

async function removeLocalPhotoFiles(relativePaths: string[]): Promise<void> {
  const localRoot = path.resolve(process.cwd(), ".local-storage");
  for (const rel of relativePaths) {
    if (!rel || !rel.startsWith("local:")) continue;
    const diskRel = rel.slice("local:".length).replace(/^\/+/, "");
    const resolved = path.resolve(localRoot, diskRel);
    if (!resolved.startsWith(localRoot + path.sep)) continue;
    try {
      await fs.unlink(resolved);
    } catch {
      // Ignore missing local files
    }
  }
}

export function assertStudentCleanupAllowed(
  env: Record<string, string | undefined> = process.env
): void {
  if (env.NODE_ENV === "production") {
    throw new Error("Refusing to run student cleanup in production (NODE_ENV=production).");
  }
  if (env.VERCEL_ENV === "production") {
    throw new Error("Refusing to run student cleanup when VERCEL_ENV=production.");
  }
  if (env.APP_ENV === "production" || env.ENVIRONMENT === "production") {
    throw new Error("Refusing to run student cleanup in a production environment.");
  }
  assertDemoSeedAllowed("demo:cleanup-students", env);
}

export async function cleanupStudentData(
  prisma: PrismaClient,
  options: StudentCleanupOptions = {}
): Promise<StudentCleanupResult> {
  const env = options.env ?? process.env;
  assertStudentCleanupAllowed(env);

  const isConfirmed =
    options.confirm === true || env.CONFIRM_STUDENT_CLEANUP === "YES";
  if (!isConfirmed) {
    throw new Error(
      "Destructive student cleanup aborted: explicit confirmation required (--confirm or CONFIRM_STUDENT_CLEANUP=YES)."
    );
  }

  const [adminUsers, plans, mealSettings, terms, menuItems, menuCycles] = await Promise.all([
    prisma.user.findMany({
      where: { role: Role.ADMIN },
      select: { id: true, email: true },
    }),
    prisma.plan.count(),
    prisma.mealSetting.count(),
    prisma.term.count(),
    prisma.menuItem.count(),
    prisma.menuCycle.count(),
  ]);

  const studentProfilesForFiles = await prisma.studentProfile.findMany({
    select: { photoThumbPath: true, photoFullPath: true },
  });

  const result = await prisma.$transaction(
    async (tx) => {
      const studentUsers = await tx.user.findMany({
        where: { role: Role.STUDENT },
        select: { id: true, email: true },
      });
      const studentUserIds = studentUsers.map((u) => u.id);
      const studentEmails = studentUsers.map((u) => u.email.toLowerCase());
      const adminUserIds = adminUsers.map((a) => a.id);

      // Delete dependent student records strictly in FK-safe order.
      // Preserve admin accounts, plans, meal settings, terms, finalized menus, and append-only audit/scan logs.
      const cancellations = await tx.cancellation.deleteMany({});
      const qrPasses = await tx.qrPass.deleteMany({});
      const refunds = await tx.refund.deleteMany({});
      const ratings = await tx.rating.deleteMany({});
      const complaints = await tx.complaint.deleteMany({});
      const guests = await tx.guest.deleteMany({
        where: { hostStudentId: { not: null } },
      });
      const subscriptions = await tx.subscription.deleteMany({});
      const mealSnapshots = await tx.mealSnapshot.deleteMany({});

      const trustedDevices =
        studentUserIds.length > 0
          ? await tx.trustedDevice.deleteMany({
              where: { userId: { in: studentUserIds } },
            })
          : { count: 0 };

      const notificationFilters: Prisma.NotificationWhereInput[] = [];
      if (studentUserIds.length > 0) {
        notificationFilters.push({ userId: { in: studentUserIds } });
      }
      if (adminUserIds.length > 0) {
        notificationFilters.push({
          userId: { in: adminUserIds },
          type: { in: STUDENT_ADMIN_NOTIFICATION_TYPES },
        });
      }
      const notifications =
        notificationFilters.length > 0
          ? await tx.notification.deleteMany({ where: { OR: notificationFilters } })
          : { count: 0 };

      const otpFilters: Prisma.OtpCodeWhereInput[] = [{ purpose: OtpPurpose.REGISTRATION }];
      if (studentEmails.length > 0) {
        otpFilters.push({ email: { in: studentEmails } });
      }
      const otpCodes = await tx.otpCode.deleteMany({
        where: { OR: otpFilters },
      });

      const realtimeEvents = await tx.realtimeEvent.deleteMany({
        where: {
          OR: [
            { channel: { startsWith: "student:" } },
            { entityType: { in: STUDENT_ENTITY_TYPES } },
          ],
        },
      });

      const studentProfiles = await tx.studentProfile.deleteMany({});

      // audit_log.actor_id has ON DELETE SET NULL; temporarily pause ONLY the user trigger
      // inside this atomic transaction so Postgres can null out deleted student actor references
      // while preserving the append-only audit ledger and re-enabling immutability before commit.
      await tx.$executeRawUnsafe(
        `ALTER TABLE "audit_log" DISABLE TRIGGER "trg_audit_log_immutable";`
      );
      const deletedStudentUsers = await tx.user.deleteMany({
        where: { role: Role.STUDENT },
      });
      await tx.$executeRawUnsafe(
        `ALTER TABLE "audit_log" ENABLE TRIGGER "trg_audit_log_immutable";`
      );

      await tx.$executeRawUnsafe(`ALTER SEQUENCE "mess_id_seq" RESTART WITH 1;`);

      const summary: StudentCleanupResult = {
        removed: {
          studentUsers: deletedStudentUsers.count,
          studentProfiles: studentProfiles.count,
          subscriptions: subscriptions.count,
          cancellations: cancellations.count,
          qrPasses: qrPasses.count,
          refunds: refunds.count,
          complaints: complaints.count,
          ratings: ratings.count,
          guests: guests.count,
          mealSnapshots: mealSnapshots.count,
          notifications: notifications.count,
          otpCodes: otpCodes.count,
          trustedDevices: trustedDevices.count,
          realtimeEvents: realtimeEvents.count,
        },
        preserved: {
          adminUsers: adminUsers.length,
          plans,
          mealSettings,
          terms,
          menuItems,
          menuCycles,
        },
      };

      await tx.auditLog.create({
        data: {
          actorId: adminUsers[0]?.id ?? null,
          actorRole: Role.ADMIN,
          action: "STUDENT_DATA_CLEANUP",
          targetType: "StudentProfile",
          targetId: "BULK_STUDENT_CLEANUP",
          afterJson: {
            reason: options.reason ?? "Student data cleanup before fresh demo student generation",
            removed: summary.removed,
            preserved: summary.preserved,
          },
          ipAddress: "127.0.0.1",
        },
      });

      return summary;
    },
    { maxWait: 10_000, timeout: 60_000 }
  );

  const filePaths = studentProfilesForFiles.flatMap((p) => [p.photoThumbPath, p.photoFullPath]);
  await removeLocalPhotoFiles(filePaths);

  return result;
}

async function promptForConfirmation(): Promise<boolean> {
  if (!input.isTTY) {
    return false;
  }
  const rl = readline.createInterface({ input, output });
  try {
    const answer = await rl.question(
      "This will delete ALL existing student accounts and student-owned records while preserving admins, menu, settings, and plans.\nType YES to continue: "
    );
    return answer.trim() === "YES";
  } finally {
    rl.close();
  }
}

async function main() {
  loadLocalEnvForCli();
  assertStudentCleanupAllowed(process.env);
  const hasFlagConfirm = process.argv.includes("--confirm");
  const hasEnvConfirm = process.env.CONFIRM_STUDENT_CLEANUP === "YES";
  const confirmed = hasFlagConfirm || hasEnvConfirm || (await promptForConfirmation());

  const prisma = new PrismaClient();
  try {
    const result = await cleanupStudentData(prisma, { confirm: confirmed, env: process.env });
    console.info("Student data cleanup complete:", JSON.stringify(result, null, 2));
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error("Student cleanup failed:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
