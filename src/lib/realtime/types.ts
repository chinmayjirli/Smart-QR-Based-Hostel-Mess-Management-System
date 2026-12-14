import { z } from "zod";

export type RealtimeConnectionState =
  | "connecting"
  | "live"
  | "reconnecting"
  | "offline"
  | "syncing";

export const REALTIME_EVENT_TYPES = [
  "student.registered",
  "student.email_verified",
  "student.reapplied",
  "student.approved",
  "student.rejected",
  "student.rejection_reversed",
  "student.suspended",
  "student.unsuspended",
  "meal.cancelled",
  "meal.uncancelled",
  "meal.closed",
  "meal.reopened",
  "menu.daily_updated",
  "menu.template_updated",
  "menu.cycle_updated",
  "qr.served",
  "qr.scan_recorded",
  "guest.booked",
  "guest.served",
  "complaint.submitted",
  "complaint.updated",
  "rating.submitted",
  "subscription.updated",
  "refund.paid",
  "notification.created",
  "notification.read",
  "settings.updated",
] as const;

export type RealtimeEventType = (typeof REALTIME_EVENT_TYPES)[number];

export const realtimeEnvelopeSchema = z.object({
  seq: z.number().int().positive(),
  channel: z.string().min(1).max(120),
  eventType: z.enum(REALTIME_EVENT_TYPES),
  entityType: z.string().min(1).max(80),
  entityId: z.string().min(1).max(120),
  payload: z.record(z.string(), z.unknown()),
  createdAt: z.string(),
});

export type RealtimeEnvelope = z.infer<typeof realtimeEnvelopeSchema>;

const FORBIDDEN_PAYLOAD_KEYS = new Set([
  "qrsecret",
  "secret",
  "token",
  "rotatingtoken",
  "password",
  "passwordhash",
  "phone",
  "phoneencrypted",
  "otp",
  "codehash",
  "sessionsecret",
  "servicerolekey",
  "supabase_service_role_key",
]);

function sanitizeValue(value: unknown, depth: number): unknown {
  if (depth > 8) return undefined;
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, depth + 1)).filter((item) => item !== undefined);
  }
  if (value && typeof value === "object" && !(value instanceof Date)) {
    const cleanObj: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_PAYLOAD_KEYS.has(k.toLowerCase())) {
        continue;
      }
      if (v === undefined) continue;
      const sanitized = sanitizeValue(v, depth + 1);
      if (sanitized !== undefined) {
        cleanObj[k] = sanitized;
      }
    }
    return cleanObj;
  }
  return value;
}

/**
 * Strips any accidental sensitive/secret fields recursively before storing or emitting a realtime payload.
 */
export function sanitizeRealtimePayload(
  raw: Record<string, unknown> | undefined
): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {};
  }
  const result = sanitizeValue(raw, 0);
  return result && typeof result === "object" && !Array.isArray(result)
    ? (result as Record<string, unknown>)
    : {};
}

export function adminChannel(): string {
  return "admin";
}

export function broadcastStudentsChannel(): string {
  return "broadcast:students";
}

export function studentChannel(userId: string): string {
  return `student:${userId}`;
}

export function getAuthorizedChannelsForUser(input: {
  userId: string;
  role: "ADMIN" | "STUDENT";
  approvalStatus?: string | null;
}): string[] {
  if (input.role === "ADMIN") {
    return [adminChannel()];
  }
  const channels = [studentChannel(input.userId)];
  if (input.approvalStatus === "APPROVED") {
    channels.push(broadcastStudentsChannel());
  }
  return channels;
}

export function isChannelAuthorizedForUser(
  channel: string,
  user: { userId: string; role: "ADMIN" | "STUDENT"; approvalStatus?: string | null }
): boolean {
  return getAuthorizedChannelsForUser(user).includes(channel);
}
