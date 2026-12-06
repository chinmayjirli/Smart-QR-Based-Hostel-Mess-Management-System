import { prisma } from "@/lib/db/prisma";
import { buildNotificationEmail, getAppEmailName, sendEmail } from "@/lib/email";

export async function sendNotification(input: {
  userId: string;
  toEmail?: string;
  toName?: string;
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
      title: input.title,
      body: input.body,
      channel: emailSentAt ? "EMAIL+IN_APP" : "IN_APP",
      emailSentAt,
    },
  });
}

export async function listUserNotifications(userId: string) {
  return prisma.notification.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
}

export async function markNotificationRead(userId: string, notificationId: string) {
  return prisma.notification.updateMany({
    where: { id: notificationId, userId, readAt: null },
    data: { readAt: new Date() },
  });
}
