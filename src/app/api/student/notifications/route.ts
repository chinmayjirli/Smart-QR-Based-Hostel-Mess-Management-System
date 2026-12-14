import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import {
  listUserNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "@/services/notification.service";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { user } = await requireAuth(Role.STUDENT);
    const notifications = await listUserNotifications(user.id);
    const unreadCount = notifications.filter((n) => !n.readAt).length;
    return NextResponse.json({ notifications, unreadCount });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(Role.STUDENT);
    const body = (await req.json()) as { notificationId?: string; action?: string };
    if (body.action === "mark_all_read") {
      await markAllNotificationsRead(user.id, "STUDENT");
    } else if (body.notificationId) {
      await markNotificationRead(user.id, body.notificationId, "STUDENT");
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
