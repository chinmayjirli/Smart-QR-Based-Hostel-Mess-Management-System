import { Prisma, Role } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { publishCommittedRealtimeEvents } from "@/lib/realtime/bus";
import {
  type RealtimeEnvelope,
  type RealtimeEventType,
  getAuthorizedChannelsForUser,
  sanitizeRealtimePayload,
} from "@/lib/realtime/types";

export interface RealtimeOutboxInput {
  channel: string;
  eventType: RealtimeEventType;
  entityType: string;
  entityId: string;
  payload?: Record<string, unknown>;
  createdAt?: Date;
}

function toEnvelope(row: {
  seq: number;
  channel: string;
  eventType: string;
  entityType: string;
  entityId: string;
  payloadJson: Prisma.JsonValue;
  createdAt: Date;
}): RealtimeEnvelope {
  const rawPayload =
    row.payloadJson && typeof row.payloadJson === "object" && !Array.isArray(row.payloadJson)
      ? (row.payloadJson as Record<string, unknown>)
      : {};
  return {
    seq: row.seq,
    channel: row.channel,
    eventType: row.eventType as RealtimeEventType,
    entityType: row.entityType,
    entityId: row.entityId,
    payload: sanitizeRealtimePayload(rawPayload),
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Inserts a realtime event inside an active Prisma transaction so events exist ONLY
 * when the underlying business mutation successfully commits.
 */
export async function recordRealtimeEventInTx(
  tx: Prisma.TransactionClient,
  input: RealtimeOutboxInput
): Promise<RealtimeEnvelope> {
  const safePayload = sanitizeRealtimePayload(input.payload);
  const created = await tx.realtimeEvent.create({
    data: {
      channel: input.channel,
      eventType: input.eventType,
      entityType: input.entityType,
      entityId: input.entityId,
      payloadJson: safePayload as Prisma.InputJsonValue,
      ...(input.createdAt ? { createdAt: input.createdAt } : {}),
    },
  });
  return toEnvelope(created);
}

export async function recordRealtimeEventsInTx(
  tx: Prisma.TransactionClient,
  inputs: RealtimeOutboxInput[]
): Promise<RealtimeEnvelope[]> {
  const created: RealtimeEnvelope[] = [];
  for (const item of inputs) {
    created.push(await recordRealtimeEventInTx(tx, item));
  }
  return created;
}

/**
 * Emits already-committed events to connected SSE streams.
 * Call ONLY after prisma.$transaction resolves!
 */
export function dispatchCommittedRealtimeEvents(events: RealtimeEnvelope[]): void {
  publishCommittedRealtimeEvents(events);
}

/**
 * Convenience helper when an operation runs in its own single transaction + outbox write.
 */
export async function commitAndEmitRealtimeEvents(inputs: RealtimeOutboxInput[]): Promise<RealtimeEnvelope[]> {
  if (inputs.length === 0) return [];
  const events = await prisma.$transaction((tx) => recordRealtimeEventsInTx(tx, inputs));
  dispatchCommittedRealtimeEvents(events);
  return events;
}

export async function getLatestRealtimeSeq(): Promise<number> {
  const latest = await prisma.realtimeEvent.findFirst({
    orderBy: { seq: "desc" },
    select: { seq: true },
  });
  return latest?.seq ?? 0;
}

export async function getMissedRealtimeEvents(
  user: { userId: string; role: Role; approvalStatus?: string | null },
  afterSeq: number,
  limit = 100
): Promise<{ latestSeq: number; events: RealtimeEnvelope[] }> {
  const channels = getAuthorizedChannelsForUser({
    userId: user.userId,
    role: user.role === Role.ADMIN ? "ADMIN" : "STUDENT",
    approvalStatus: user.approvalStatus,
  });

  const [rows, latestSeq] = await Promise.all([
    prisma.realtimeEvent.findMany({
      where: {
        seq: { gt: Math.max(0, afterSeq) },
        channel: { in: channels },
      },
      orderBy: { seq: "asc" },
      take: limit,
    }),
    getLatestRealtimeSeq(),
  ]);

  return {
    latestSeq,
    events: rows.map(toEnvelope),
  };
}
