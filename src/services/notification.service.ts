import { prisma } from "@/lib/db/prisma";
import { toIstDateString } from "@/lib/time/ist";
import { brevoEmailProvider } from "@/lib/email/brevo";

const DAILY_EMAIL_CAP = 300;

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
    const todayIst = toIstDateString();
    const startOfIstDay = new Date(`${todayIst}T00:00:00+05:30`);
    const sentTodayCount = await prisma.notification.count({
      where: { emailSentAt: { gte: startOfIstDay } },
    });

    // Keep transactional notification email volume under 300/day (reserving headroom for OTPs)
    if (sentTodayCount < DAILY_EMAIL_CAP - 50) {
      try {
        const res = await brevoEmailProvider.sendEmail({
          toEmail: input.toEmail,
          toName: input.toName,
          subject: input.title,
          textContent: input.body,
          htmlContent: `<p>${input.body.replace(/</g, "&lt;").replace(/>/g, "&gt;")}</p>`,
        });
        if (res.delivered) {
          emailSentAt = new Date();
        }
      } catch {
        // Non-fatal: in-app notification still recorded
      }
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
