"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AdminShell } from "@/components/layout/admin-shell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatIstDateTime } from "@/lib/time/ist";

interface AuditRow {
  id: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  beforeJson: unknown;
  afterJson: unknown;
  ipAddress: string | null;
  createdAt: string;
  actor: { name: string; email: string } | null;
}

export default function AdminAuditLogPage() {
  const router = useRouter();
  const [logs, setLogs] = useState<AuditRow[]>([]);

  useEffect(() => {
    fetch("/api/admin/audit-log?limit=100")
      .then(async (res) => {
        if (res.status === 401 || res.status === 403) {
          router.push("/admin/login");
          return;
        }
        const json = (await res.json()) as { logs?: AuditRow[] };
        setLogs(json.logs ?? []);
      })
      .catch(() => undefined);
  }, [router]);

  return (
    <AdminShell>
      <div className="space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-light-outline-variant pb-4">
          <div>
            <h1 className="font-headline text-2xl font-bold tracking-tight text-light-on-surface sm:text-3xl">
              Activity &amp; Audit Logs
            </h1>
            <p className="font-body text-sm text-light-on-surface-variant">
              Insert-only audit trail recording every administrative and security event.
            </p>
          </div>
          <span className="rounded-full bg-light-primary-soft px-3 py-1 font-label text-xs font-semibold text-light-on-primary-soft tabular-nums">
            {logs.length} Entries
          </span>
        </header>
        <Card className="border-light-outline-variant bg-light-surface shadow-sm">
          <CardHeader>
            <CardTitle className="font-headline text-base">Insert-Only Audit Log</CardTitle>
            <CardDescription>
              Every sensitive action is permanently recorded (who, what, when, before/after).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-2.5 md:hidden">
              {logs.map((log) => (
                <div
                  key={log.id}
                  className="rounded-md border border-light-outline-variant bg-light-surface-subtle p-3 text-xs space-y-1.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-light-on-surface">{log.action}</span>
                    <span className="font-mono text-[11px] text-light-on-surface-variant tabular-nums">
                      {formatIstDateTime(new Date(log.createdAt))}
                    </span>
                  </div>
                  <p className="text-light-on-surface-variant">
                    {log.actor ? `${log.actor.name} (${log.actorRole})` : log.actorRole} ·{" "}
                    <span className="font-mono">
                      {log.targetType}:{log.targetId.slice(0, 10)}
                    </span>
                  </p>
                  {Boolean(log.beforeJson || log.afterJson) && (
                    <p className="break-all font-mono text-[11px] text-muted-foreground">
                      {log.beforeJson ? `before=${JSON.stringify(log.beforeJson)} ` : ""}
                      {log.afterJson ? `after=${JSON.stringify(log.afterJson)}` : ""}
                    </p>
                  )}
                </div>
              ))}
              {logs.length === 0 && (
                <p className="py-6 text-center text-muted-foreground">No audit entries yet.</p>
              )}
            </div>

            <div className="hidden overflow-x-auto md:block">
              <table className="w-full table-fixed border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b text-muted-foreground">
                    <th className="w-36 py-2 pr-3">When (IST)</th>
                    <th className="w-36 py-2 pr-3">Actor</th>
                    <th className="w-40 py-2 pr-3">Action</th>
                    <th className="w-36 py-2 pr-3">Target</th>
                    <th className="py-2 pr-3">Details (Before / After)</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((log) => (
                    <tr key={log.id} className="border-b align-top">
                      <td className="py-2 pr-3 break-words tabular-nums">
                        {formatIstDateTime(new Date(log.createdAt))}
                      </td>
                      <td className="py-2 pr-3 break-words">
                        {log.actor ? `${log.actor.name} (${log.actorRole})` : log.actorRole}
                      </td>
                      <td className="py-2 pr-3 font-medium break-words">{log.action}</td>
                      <td className="py-2 pr-3 break-all">
                        {log.targetType}:{log.targetId.slice(0, 10)}
                      </td>
                      <td className="py-2 pr-3 font-mono text-[11px] text-muted-foreground break-all">
                        {log.beforeJson ? `before=${JSON.stringify(log.beforeJson)} ` : ""}
                        {log.afterJson ? `after=${JSON.stringify(log.afterJson)}` : ""}
                      </td>
                    </tr>
                  ))}
                  {logs.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-muted-foreground">
                        No audit entries yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </div>
    </AdminShell>
  );
}
