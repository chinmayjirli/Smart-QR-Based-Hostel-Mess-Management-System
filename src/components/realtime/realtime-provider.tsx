"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  REALTIME_EVENT_TYPES,
  type RealtimeConnectionState,
  type RealtimeEnvelope,
  type RealtimeEventType,
} from "@/lib/realtime/types";

type RealtimeEventHandler = (event: RealtimeEnvelope) => void;
type RealtimeResyncHandler = () => void | Promise<void>;

interface RealtimeContextValue {
  status: RealtimeConnectionState;
  lastSeq: number;
  lastSyncedAt: string | null;
  lastEvent: RealtimeEnvelope | null;
  disconnect: () => void;
  syncNow: () => Promise<void>;
  subscribe: (
    eventTypes: RealtimeEventType | readonly RealtimeEventType[] | "*",
    handler: RealtimeEventHandler
  ) => () => void;
  subscribeResync: (handler: RealtimeResyncHandler) => () => void;
}

const RealtimeContext = createContext<RealtimeContextValue | null>(null);

const MAX_SEEN_SEQS = 600;

interface RealtimeProviderProps {
  children: React.ReactNode;
  userId?: string;
  enabled?: boolean;
}

export function RealtimeProvider({
  children,
  userId,
  enabled = true,
}: RealtimeProviderProps) {
  const [status, setStatus] = useState<RealtimeConnectionState>(
    enabled ? "connecting" : "offline"
  );
  const [lastSeq, setLastSeq] = useState<number>(0);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [lastEvent, setLastEvent] = useState<RealtimeEnvelope | null>(null);

  const esRef = useRef<EventSource | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const backoffAttemptRef = useRef<number>(0);
  const lastSeqRef = useRef<number>(0);
  const seenSeqOrderRef = useRef<number[]>([]);
  const seenSeqSetRef = useRef<Set<number>>(new Set());
  const hasConnectedOnceRef = useRef<boolean>(false);
  const intentionalCloseRef = useRef<boolean>(false);
  const userIdRef = useRef<string | undefined>(userId);

  const subscribersRef = useRef<
    Map<
      symbol,
      {
        filter: "*" | Set<RealtimeEventType>;
        handler: RealtimeEventHandler;
      }
    >
  >(new Map());
  const resyncSubscribersRef = useRef<Map<symbol, RealtimeResyncHandler>>(new Map());

  const clearTimer = useCallback(() => {
    if (reconnectTimerRef.current !== null) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  }, []);

  const closeStream = useCallback(() => {
    clearTimer();
    if (esRef.current) {
      esRef.current.close();
      esRef.current = null;
    }
  }, [clearTimer]);

  const recordAndDispatchEnvelope = useCallback((envelope: RealtimeEnvelope) => {
    if (typeof envelope.seq === "number" && envelope.seq > 0) {
      if (seenSeqSetRef.current.has(envelope.seq)) {
        return;
      }
      seenSeqSetRef.current.add(envelope.seq);
      seenSeqOrderRef.current.push(envelope.seq);
      while (seenSeqOrderRef.current.length > MAX_SEEN_SEQS) {
        const evicted = seenSeqOrderRef.current.shift();
        if (evicted !== undefined) {
          seenSeqSetRef.current.delete(evicted);
        }
      }
      if (envelope.seq > lastSeqRef.current) {
        lastSeqRef.current = envelope.seq;
        setLastSeq(envelope.seq);
      }
    }

    setLastEvent(envelope);
    setLastSyncedAt(new Date().toISOString());

    for (const sub of subscribersRef.current.values()) {
      if (sub.filter === "*" || sub.filter.has(envelope.eventType)) {
        try {
          sub.handler(envelope);
        } catch {
          // Keep stream alive if a UI subscriber handler throws
        }
      }
    }
  }, []);

  const notifyResyncSubscribers = useCallback(async () => {
    const tasks: Array<void | Promise<void>> = [];
    for (const fn of resyncSubscribersRef.current.values()) {
      try {
        tasks.push(fn());
      } catch {
        // Ignore subscriber errors during resync
      }
    }
    if (tasks.length > 0) {
      await Promise.allSettled(tasks);
    }
  }, []);

  const syncMissedEvents = useCallback(async () => {
    if (intentionalCloseRef.current || !enabled) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setStatus("offline");
      return;
    }

    setStatus("syncing");
    try {
      const res = await fetch(`/api/realtime/sync?since=${lastSeqRef.current}`, {
        cache: "no-store",
      });
      if (res.status === 401 || res.status === 403) {
        intentionalCloseRef.current = true;
        closeStream();
        setStatus("offline");
        return;
      }
      if (res.ok) {
        const data = (await res.json()) as {
          latestSeq?: number;
          events?: RealtimeEnvelope[];
        };
        if (Array.isArray(data.events)) {
          for (const evt of data.events) {
            recordAndDispatchEnvelope(evt);
          }
        }
        if (typeof data.latestSeq === "number" && data.latestSeq > lastSeqRef.current) {
          lastSeqRef.current = data.latestSeq;
          setLastSeq(data.latestSeq);
        }
        await notifyResyncSubscribers();
        setLastSyncedAt(new Date().toISOString());
        if (esRef.current && esRef.current.readyState === EventSource.OPEN) {
          setStatus("live");
        }
      }
    } catch {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setStatus("offline");
      } else {
        setStatus("reconnecting");
      }
    }
  }, [closeStream, enabled, notifyResyncSubscribers, recordAndDispatchEnvelope]);

  const connectStreamRef = useRef<() => void>(() => {});

  const scheduleReconnect = useCallback(() => {
    if (intentionalCloseRef.current || !enabled) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setStatus("offline");
      return;
    }
    clearTimer();
    const attempt = backoffAttemptRef.current;
    backoffAttemptRef.current = Math.min(attempt + 1, 5);
    const delayMs = Math.min(1000 * Math.pow(2, attempt), 15000);
    setStatus("reconnecting");
    reconnectTimerRef.current = setTimeout(() => {
      connectStreamRef.current();
    }, delayMs);
  }, [clearTimer, enabled]);

  const connectStream = useCallback(() => {
    if (!enabled || intentionalCloseRef.current) return;
    if (typeof window === "undefined" || typeof EventSource === "undefined") return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setStatus("offline");
      return;
    }

    closeStream();
    setStatus(hasConnectedOnceRef.current ? "reconnecting" : "connecting");

    const streamUrl =
      lastSeqRef.current > 0
        ? `/api/realtime/stream?since=${lastSeqRef.current}`
        : "/api/realtime/stream";

    const es = new EventSource(streamUrl);
    esRef.current = es;

    es.addEventListener("realtime.connected", (rawEvent) => {
      try {
        const parsed = JSON.parse((rawEvent as MessageEvent<string>).data) as {
          latestSeq?: number;
          resumedFrom?: number;
        };
        const wasReconnect = hasConnectedOnceRef.current;
        hasConnectedOnceRef.current = true;
        backoffAttemptRef.current = 0;

        if (typeof parsed.latestSeq === "number") {
          if (lastSeqRef.current === 0) {
            lastSeqRef.current = parsed.latestSeq;
            setLastSeq(parsed.latestSeq);
          } else if (parsed.latestSeq > lastSeqRef.current) {
            // Let SSE replay or explicit sync catch up anything skipped
          }
        }
        setLastSyncedAt(new Date().toISOString());
        if (wasReconnect) {
          void syncMissedEvents().then(() => {
            if (!intentionalCloseRef.current && esRef.current === es) {
              setStatus("live");
            }
          });
        } else {
          setStatus("live");
        }
      } catch {
        setStatus("live");
      }
    });

    es.addEventListener("realtime.unauthorized", () => {
      intentionalCloseRef.current = true;
      closeStream();
      setStatus("offline");
    });

    for (const evtType of REALTIME_EVENT_TYPES) {
      es.addEventListener(evtType, (rawEvent) => {
        try {
          const envelope = JSON.parse(
            (rawEvent as MessageEvent<string>).data
          ) as RealtimeEnvelope;
          recordAndDispatchEnvelope(envelope);
        } catch {
          // Ignore malformed SSE payload
        }
      });
    }

    es.onerror = () => {
      if (esRef.current !== es) return;
      es.close();
      esRef.current = null;
      scheduleReconnect();
    };
  }, [closeStream, enabled, recordAndDispatchEnvelope, scheduleReconnect, syncMissedEvents]);

  connectStreamRef.current = connectStream;

  const disconnect = useCallback(() => {
    intentionalCloseRef.current = true;
    closeStream();
    seenSeqSetRef.current.clear();
    seenSeqOrderRef.current = [];
    lastSeqRef.current = 0;
    hasConnectedOnceRef.current = false;
    setLastSeq(0);
    setLastEvent(null);
    setStatus("offline");
  }, [closeStream]);

  useEffect(() => {
    if (userIdRef.current !== userId) {
      userIdRef.current = userId;
      seenSeqSetRef.current.clear();
      seenSeqOrderRef.current = [];
      lastSeqRef.current = 0;
      hasConnectedOnceRef.current = false;
      setLastSeq(0);
      setLastEvent(null);
    }

    if (!enabled) {
      closeStream();
      setStatus("offline");
      return;
    }

    intentionalCloseRef.current = false;
    connectStream();

    const handleOffline = () => {
      closeStream();
      setStatus("offline");
    };

    const handleOnline = () => {
      if (intentionalCloseRef.current) return;
      backoffAttemptRef.current = 0;
      connectStream();
      void syncMissedEvents();
    };

    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);

    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
      closeStream();
    };
  }, [closeStream, connectStream, enabled, syncMissedEvents, userId]);

  const subscribe = useCallback(
    (
      eventTypes: RealtimeEventType | readonly RealtimeEventType[] | "*",
      handler: RealtimeEventHandler
    ) => {
      const id = Symbol("rt-sub");
      const filter =
        eventTypes === "*"
          ? "*"
          : new Set(Array.isArray(eventTypes) ? eventTypes : [eventTypes]);
      subscribersRef.current.set(id, { filter, handler });
      return () => {
        subscribersRef.current.delete(id);
      };
    },
    []
  );

  const subscribeResync = useCallback((handler: RealtimeResyncHandler) => {
    const id = Symbol("rt-resync");
    resyncSubscribersRef.current.set(id, handler);
    return () => {
      resyncSubscribersRef.current.delete(id);
    };
  }, []);

  const value = useMemo<RealtimeContextValue>(
    () => ({
      status,
      lastSeq,
      lastSyncedAt,
      lastEvent,
      disconnect,
      syncNow: syncMissedEvents,
      subscribe,
      subscribeResync,
    }),
    [
      disconnect,
      lastEvent,
      lastSeq,
      lastSyncedAt,
      status,
      subscribe,
      subscribeResync,
      syncMissedEvents,
    ]
  );

  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}

const NOOP_CONTEXT: RealtimeContextValue = {
  status: "offline",
  lastSeq: 0,
  lastSyncedAt: null,
  lastEvent: null,
  disconnect: () => {},
  syncNow: async () => {},
  subscribe: () => () => {},
  subscribeResync: () => () => {},
};

export function useRealtimeStatus(): RealtimeContextValue {
  return useContext(RealtimeContext) ?? NOOP_CONTEXT;
}

export function useRealtimeEvent(
  eventTypes: RealtimeEventType | readonly RealtimeEventType[] | "*",
  handler: RealtimeEventHandler
) {
  const ctx = useRealtimeStatus();
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  const key: string =
    typeof eventTypes === "string" ? eventTypes : eventTypes.join(",");

  useEffect(() => {
    return ctx.subscribe(
      key === "*" ? "*" : (key.split(",") as RealtimeEventType[]),
      (evt) => {
        handlerRef.current(evt);
      }
    );
  }, [ctx, key]);
}

export function useRealtimeResync(handler: RealtimeResyncHandler) {
  const ctx = useRealtimeStatus();
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    return ctx.subscribeResync(() => handlerRef.current());
  }, [ctx]);
}

export function RealtimeBridge({
  events,
  onEvent,
  onResync,
}: {
  events: RealtimeEventType | readonly RealtimeEventType[] | "*";
  onEvent: RealtimeEventHandler;
  onResync?: RealtimeResyncHandler;
}) {
  useRealtimeEvent(events, onEvent);
  useRealtimeResync(() => {
    if (onResync) return onResync();
  });
  return null;
}
