import { Role } from "@prisma/client";
import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { handleApiError } from "@/lib/errors";
import { subscribeRealtimeEvents } from "@/lib/realtime/bus";
import {
  broadcastStudentsChannel,
  getAuthorizedChannelsForUser,
  type RealtimeEnvelope,
} from "@/lib/realtime/types";
import {
  getLatestRealtimeSeq,
  getMissedRealtimeEvents,
} from "@/services/realtime.service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function parseSinceSeq(req: NextRequest): number | null {
  const lastEventHeader = req.headers.get("last-event-id");
  const sinceParam = req.nextUrl.searchParams.get("since");
  const raw = lastEventHeader ?? sinceParam;
  if (raw === null || raw.trim() === "") {
    return null;
  }
  const num = Number(raw);
  if (!Number.isSafeInteger(num) || num < 0) {
    return null;
  }
  return num;
}

export async function GET(req: NextRequest) {
  try {
    const { user, session } = await requireAuth();

    let approvalStatus: string | null = null;
    if (user.role === Role.STUDENT) {
      const profile = await prisma.studentProfile.findUnique({
        where: { userId: user.id },
        select: { approvalStatus: true },
      });
      approvalStatus = profile?.approvalStatus ?? null;
    }

    const authorizedSet = new Set(
      getAuthorizedChannelsForUser({
        userId: user.id,
        role: user.role === Role.ADMIN ? "ADMIN" : "STUDENT",
        approvalStatus,
      })
    );

    const requestedSince = parseSinceSeq(req);
    const initialLatestSeq = await getLatestRealtimeSeq();
    let lastSentSeq = requestedSince ?? initialLatestSeq;
    const seenSeqs = new Set<number>();

    const missed =
      requestedSince !== null && requestedSince < initialLatestSeq
        ? await getMissedRealtimeEvents(
            { userId: user.id, role: user.role, approvalStatus },
            requestedSince,
            150
          )
        : { latestSeq: initialLatestSeq, events: [] };

    const encoder = new TextEncoder();
    let cleanupFn: (() => void) | null = null;

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        let closed = false;

        const safeEnqueue = (chunk: string) => {
          if (closed) return;
          try {
            controller.enqueue(encoder.encode(chunk));
          } catch {
            cleanup();
          }
        };

        const sendEnvelope = (ev: RealtimeEnvelope, fromLiveBus = false) => {
          if (!authorizedSet.has(ev.channel) || seenSeqs.has(ev.seq)) {
            return;
          }
          if (!fromLiveBus && ev.seq <= lastSentSeq) {
            return;
          }
          seenSeqs.add(ev.seq);
          if (seenSeqs.size > 500) {
            const oldest = seenSeqs.values().next().value;
            if (oldest !== undefined) seenSeqs.delete(oldest);
          }
          if (ev.seq > lastSentSeq) {
            lastSentSeq = ev.seq;
          }

          // Keep broadcast entitlement synchronized immediately on live approval/suspension transitions
          if (user.role === Role.STUDENT && ev.channel === `student:${user.id}`) {
            if (ev.eventType === "student.approved" || ev.eventType === "student.unsuspended") {
              authorizedSet.add(broadcastStudentsChannel());
            } else if (ev.eventType === "student.suspended" || ev.eventType === "student.rejected") {
              authorizedSet.delete(broadcastStudentsChannel());
            }
          }

          safeEnqueue(`id: ${ev.seq}\nevent: ${ev.eventType}\ndata: ${JSON.stringify(ev)}\n\n`);
        };

        const cleanup = () => {
          if (closed) return;
          closed = true;
          unsubscribeBus();
          clearInterval(heartbeatId);
          req.signal.removeEventListener("abort", cleanup);
          try {
            controller.close();
          } catch {
            // Stream already closed.
          }
        };
        cleanupFn = cleanup;

        // Open SSE stream + emit connected frame and missed replay events
        safeEnqueue(`retry: 2500\n`);
        safeEnqueue(
          `id: ${initialLatestSeq}\nevent: realtime.connected\ndata: ${JSON.stringify({
            latestSeq: initialLatestSeq,
            replayedCount: missed.events.length,
            role: user.role,
          })}\n\n`
        );

        for (const ev of missed.events) {
          sendEnvelope(ev);
        }

        const unsubscribeBus = subscribeRealtimeEvents((ev) => {
          sendEnvelope(ev, true);
        });

        const heartbeatId = setInterval(() => {
          void (async () => {
            if (closed) return;
            try {
              const freshUser = await prisma.user.findUnique({
                where: { id: user.id },
                select: { isActive: true, sessionVersion: true },
              });
              if (
                !freshUser ||
                !freshUser.isActive ||
                freshUser.sessionVersion !== session.sessionVersion
              ) {
                safeEnqueue(`event: realtime.unauthorized\ndata: {"reason":"session_ended"}\n\n`);
                cleanup();
                return;
              }
              safeEnqueue(`: ping ${Date.now()}\n\n`);
            } catch {
              safeEnqueue(`: ping ${Date.now()}\n\n`);
            }
          })();
        }, 15_000);

        req.signal.addEventListener("abort", cleanup);
      },
      cancel() {
        cleanupFn?.();
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-store, must-revalidate, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
