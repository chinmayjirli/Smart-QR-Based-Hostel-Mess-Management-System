import { EventEmitter } from "node:events";
import type { RealtimeEnvelope } from "@/lib/realtime/types";

const REALTIME_EVENT_TOPIC = "messmate:realtime:event";

type RealtimeGlobal = typeof globalThis & {
  __messmateRealtimeEmitter?: EventEmitter;
};

function getGlobalEmitter(): EventEmitter {
  const g = globalThis as RealtimeGlobal;
  if (!g.__messmateRealtimeEmitter) {
    const emitter = new EventEmitter();
    emitter.setMaxListeners(0);
    g.__messmateRealtimeEmitter = emitter;
  }
  return g.__messmateRealtimeEmitter;
}

/**
 * Publishes already-committed realtime envelopes to local active SSE subscribers.
 * Safe to invoke multiple times or in serverless runtimes where persistent sockets are absent
 * (persisted outbox rows remain replayable via Last-Event-ID / ?since=).
 */
export function publishCommittedRealtimeEvents(events: RealtimeEnvelope[]): void {
  if (events.length === 0) return;
  const emitter = getGlobalEmitter();
  for (const ev of events) {
    emitter.emit(REALTIME_EVENT_TOPIC, ev);
  }
}

export function subscribeRealtimeEvents(
  listener: (event: RealtimeEnvelope) => void
): () => void {
  const emitter = getGlobalEmitter();
  emitter.on(REALTIME_EVENT_TOPIC, listener);
  return () => {
    emitter.off(REALTIME_EVENT_TOPIC, listener);
  };
}
