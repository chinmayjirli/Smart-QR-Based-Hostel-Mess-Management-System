import { ApprovalStatus, Prisma, Role } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { buildNotificationEmail, getAppEmailName, sendEmail } from "@/lib/email";
import { getActiveMealSettings } from "@/services/settings.service";

export async function sendNotification(input: {
  userId: string;
  toEmail?: string;
  toName?: string;
  type?: string;
  payloadJson?: Prisma.InputJsonValue;
  title: string;
  body: string;
  sendEmail?: boolean;
}) {
  let emailSentAt: Date | null = null;

  if (input.sendEmail && input.toEmail) {
    const template = buildNotificationEmail({
      title: input.title,
      body: input.body,
      appName: getAppEmailName(),
    });

    try {
      const res = await sendEmail({
        to: input.toEmail,
        subject: template.subject,
        text: template.text,
        html: template.html,
        purpose: "notification",
      });
      if (res.delivered) {
        emailSentAt = new Date();
      }
    } catch {
      // Non-fatal: fall back cleanly to in-app notification only
    }
  }

  return prisma.notification.create({
    data: {
      userId: input.userId,
      type: input.type ?? "GENERAL",
      ...(input.payloadJson !== undefined ? { payloadJson: input.payloadJson } : {}),
      title: input.title,
      body: input.body,
      channel: emailSentAt ? "EMAIL+IN_APP" : "IN_APP",
      emailSentAt,
    },
  });
}

/**
 * Notifies every active admin when a new student registers or re-applies.
 * In-app notification is always created; email notification respects the opt-in admin setting
 * and the Gmail daily quota guard.
 */
export async function notifyActiveAdminsOfRegistration(input: {
  studentProfileId: string;
  studentName: string;
  studentUsn: string;
  isReapply?: boolean;
}) {
  const [admins, activeSettings] = await Promise.all([
    prisma.user.findMany({
      where: { role: Role.ADMIN, isActive: true },
      select: { id: true, email: true, name: true },
    }),
    getActiveMealSettings().catch(() => ({ emailAdminOnNewReg: false })),
  ]);

  if (admins.length === 0) return [];

  const title = "New registration request";
  const body = input.isReapply
    ? `${input.studentName} (${input.studentUsn}) re-applied for approval.`
    : `${input.studentName} (${input.studentUsn}) submitted a registration request.`;
  const payloadJson: Prisma.InputJsonValue = {
    studentProfileId: input.studentProfileId,
    studentName: input.studentName,
    studentUsn: input.studentUsn,
    isReapply: Boolean(input.isReapply),
  };

  const shouldEmail = Boolean(activeSettings?.emailAdminOnNewReg);

  return Promise.all(
    admins.map((admin) =>
      sendNotification({
        userId: admin.id,
        toEmail: admin.email,
        toName: admin.name,
        type: "NEW_REGISTRATION",
        payloadJson,
        title,
        body,
        sendEmail: shouldEmail,
      })
    )
  );
}

export async function listUserNotifications(userId: string) {
  return prisma.notification.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
}

export async function getAdminNotificationSummary(adminUserId: string) {
  const [notifications, unreadCount, pendingApprovalsCount] = await Promise.all([
    prisma.notification.findMany({
      where: { userId: adminUserId },
      orderBy: { createdAt: "desc" },
      take: 10,
    }),
    prisma.notification.count({
      where: { userId: adminUserId, readAt: null },
    }),
    prisma.studentProfile.count({
      where: { approvalStatus: ApprovalStatus.PENDING },
    }),
  ]);

  return {
    notifications,
    unreadCount,
    pendingApprovalsCount,
  };
}

export async function markNotificationRead(userId: string, notificationId: string) {
  return prisma.notification.updateMany({
    where: { id: notificationId, userId, readAt: null },
    data: { readAt: new Date() },
  });
}

export async function markAllNotificationsRead(userId: string) {
  return prisma.notification.updateMany({
    where: { userId, readAt: null },
    data: { readAt: new Date() },
  });
}
