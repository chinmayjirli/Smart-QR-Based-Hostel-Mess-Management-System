import { Prisma, Role } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { buildNotificationEmail, getAppEmailName, sendEmail } from "@/lib/email";
import { adminChannel, studentChannel } from "@/lib/realtime/types";
import { getActiveMealSettings } from "@/services/settings.service";
import {
  commitAndEmitRealtimeEvents,
  dispatchCommittedRealtimeEvents,
  recordRealtimeEventInTx,
  recordRealtimeEventsInTx,
  type RealtimeOutboxInput,
} from "@/services/realtime.service";

export async function sendNotification(input: {
  userId: string;
  audience?: "ADMIN" | "STUDENT";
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

  const notifType = input.type ?? "GENERAL";
  const { created, events } = await prisma.$transaction(async (tx) => {
    const row = await tx.notification.create({
      data: {
        userId: input.userId,
        type: notifType,
        ...(input.payloadJson !== undefined ? { payloadJson: input.payloadJson } : {}),
        title: input.title,
        body: input.body,
        channel: emailSentAt ? "EMAIL+IN_APP" : "IN_APP",
        emailSentAt,
      },
    });
    const outbox = await recordRealtimeEventInTx(tx, {
      channel: input.audience === "ADMIN" ? adminChannel() : studentChannel(input.userId),
      eventType: "notification.created",
      entityType: "Notification",
      entityId: row.id,
      payload: {
        notificationId: row.id,
        targetUserId: input.userId,
        type: notifType,
        title: input.title,
        body: input.body,
      },
    });
    return { created: row, events: [outbox] };
  });

  dispatchCommittedRealtimeEvents(events);
  return created;
}

/**
 * Creates in-app notifications + transactional outbox events for active admins inside a transaction.
 */
export async function createAdminNotificationsInTx(
  tx: Prisma.TransactionClient,
  input: {
    type: string;
    title: string;
    body: string;
    payloadJson?: Prisma.InputJsonValue;
    createdAt?: Date;
  }
) {
  const admins = await tx.user.findMany({
    where: { role: Role.ADMIN, isActive: true },
    select: { id: true },
  });
  if (admins.length === 0) return [];

  const createdNotifications = await Promise.all(
    admins.map((admin) =>
      tx.notification.create({
        data: {
          userId: admin.id,
          type: input.type,
          title: input.title,
          body: input.body,
          ...(input.payloadJson !== undefined ? { payloadJson: input.payloadJson } : {}),
          channel: "IN_APP",
          ...(input.createdAt ? { createdAt: input.createdAt } : {}),
        },
      })
    )
  );

  const firstNotif = createdNotifications[0];
  const outboxInputs: RealtimeOutboxInput[] = firstNotif
    ? [
        {
          channel: adminChannel(),
          eventType: "notification.created",
          entityType: "Notification",
          entityId: firstNotif.id,
          payload: {
            notificationId: firstNotif.id,
            type: input.type,
            title: input.title,
            body: input.body,
          },
          createdAt: input.createdAt,
        },
      ]
    : [];

  return recordRealtimeEventsInTx(tx, outboxInputs);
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
        audience: "ADMIN",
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
      take: 15,
    }),
    prisma.notification.count({
      where: { userId: adminUserId, readAt: null },
    }),
    prisma.studentProfile.count({
      where: { approvalStatus: "PENDING" },
    }),
  ]);

  return { notifications, unreadCount, pendingApprovalsCount };
}

export async function markNotificationRead(
  userId: string,
  notificationId: string,
  audience: "ADMIN" | "STUDENT" = "STUDENT"
) {
  const res = await prisma.notification.updateMany({
    where: { id: notificationId, userId, readAt: null },
    data: { readAt: new Date() },
  });
  if (res.count > 0) {
    await commitAndEmitRealtimeEvents([
      {
        channel: audience === "ADMIN" ? adminChannel() : studentChannel(userId),
        eventType: "notification.read",
        entityType: "Notification",
        entityId: notificationId,
        payload: { notificationId, targetUserId: userId },
      },
    ]);
  }
  return res;
}

export async function markAllNotificationsRead(
  userId: string,
  audience: "ADMIN" | "STUDENT" = "STUDENT"
) {
  const res = await prisma.notification.updateMany({
    where: { userId, readAt: null },
    data: { readAt: new Date() },
  });
  if (res.count > 0) {
    await commitAndEmitRealtimeEvents([
      {
        channel: audience === "ADMIN" ? adminChannel() : studentChannel(userId),
        eventType: "notification.read",
        entityType: "Notification",
        entityId: userId,
        payload: { markAll: true, targetUserId: userId },
      },
    ]);
  }
  return res;
}
