import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { isDemoMode } from "@/lib/env";
import { handleApiError } from "@/lib/errors";
import { enforceIpRateLimit } from "@/lib/security/rate-limit";
import {
  getAdminNotificationSummary,
  markAllNotificationsRead,
  markNotificationRead,
} from "@/services/notification.service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate",
};

const postSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("mark_all_read") }),
  z.object({ action: z.literal("mark_read"), notificationId: z.string().min(1) }),
]);

export async function GET() {
  try {
    const { user } = await requireAuth(Role.ADMIN);
    await enforceIpRateLimit(`admin_notif:${user.id}`, "admin_notif", 120, 60 * 1000);

    const summary = await getAdminNotificationSummary(user.id);
    return NextResponse.json({ ...summary, demoMode: isDemoMode() }, { headers: NO_STORE_HEADERS });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(Role.ADMIN);
    const body = await req.json();
    const parsed = postSchema.parse(body);

    if (parsed.action === "mark_all_read") {
      await markAllNotificationsRead(user.id, "ADMIN");
    } else {
      await markNotificationRead(user.id, parsed.notificationId, "ADMIN");
    }

    const summary = await getAdminNotificationSummary(user.id);
    return NextResponse.json({ ok: true, ...summary }, { headers: NO_STORE_HEADERS });
  } catch (err) {
    return handleApiError(err);
  }
}
