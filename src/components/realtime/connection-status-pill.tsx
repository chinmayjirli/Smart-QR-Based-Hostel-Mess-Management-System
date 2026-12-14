"use client";

import type { RealtimeConnectionState } from "@/lib/realtime/types";

interface ConnectionStatusPillProps {
  status: RealtimeConnectionState;
  labelSuffix?: string;
  onSyncClick?: () => void;
  compact?: boolean;
}

const STATUS_META: Record<
  RealtimeConnectionState,
  {
    label: string;
    containerClass: string;
    dotClass: string;
    pulse: boolean;
  }
> = {
  live: {
    label: "Live",
    containerClass: "border-emerald-200 bg-emerald-50 text-emerald-700",
    dotClass: "bg-emerald-500",
    pulse: true,
  },
  connecting: {
    label: "Connecting",
    containerClass: "border-amber-200 bg-amber-50 text-amber-700",
    dotClass: "bg-amber-500",
    pulse: true,
  },
  reconnecting: {
    label: "Reconnecting",
    containerClass: "border-amber-200 bg-amber-50 text-amber-700",
    dotClass: "bg-amber-500",
    pulse: true,
  },
  syncing: {
    label: "Syncing",
    containerClass: "border-blue-200 bg-blue-50 text-blue-700",
    dotClass: "bg-blue-500",
    pulse: true,
  },
  offline: {
    label: "Offline",
    containerClass: "border-slate-200 bg-slate-100 text-slate-600",
    dotClass: "bg-slate-400",
    pulse: false,
  },
};

export function ConnectionStatusPill({
  status,
  labelSuffix,
  onSyncClick,
  compact = false,
}: ConnectionStatusPillProps) {
  const meta = STATUS_META[status];
  const content = (
    <>
      <span className="relative flex h-2 w-2 shrink-0">
        {meta.pulse ? (
          <span
            className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${meta.dotClass}`}
          />
        ) : null}
        <span className={`relative inline-flex h-2 w-2 rounded-full ${meta.dotClass}`} />
      </span>
      <span>{meta.label}</span>
      {!compact && labelSuffix ? (
        <span className="text-[11px] font-normal opacity-80">· {labelSuffix}</span>
      ) : null}
    </>
  );

  if (onSyncClick) {
    return (
      <button
        type="button"
        onClick={onSyncClick}
        data-testid="connection-status-pill"
        data-status={status}
        title={`Realtime connection: ${meta.label}. Click to sync missed updates.`}
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors hover:opacity-90 ${meta.containerClass}`}
      >
        {content}
      </button>
    );
  }

  return (
    <span
      data-testid="connection-status-pill"
      data-status={status}
      title={`Realtime connection: ${meta.label}`}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${meta.containerClass}`}
    >
      {content}
    </span>
  );
}
