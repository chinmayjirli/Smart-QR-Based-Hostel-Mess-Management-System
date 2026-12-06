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
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b text-muted-foreground">
                    <th className="py-2 pr-3">When (IST)</th>
                    <th className="py-2 pr-3">Actor</th>
                    <th className="py-2 pr-3">Action</th>
                    <th className="py-2 pr-3">Target</th>
                    <th className="py-2 pr-3">Details (Before / After)</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((log) => (
                    <tr key={log.id} className="border-b align-top">
                      <td className="py-2 pr-3 whitespace-nowrap">
                        {formatIstDateTime(new Date(log.createdAt))}
                      </td>
                      <td className="py-2 pr-3">
                        {log.actor ? `${log.actor.name} (${log.actorRole})` : log.actorRole}
                      </td>
                      <td className="py-2 pr-3 font-medium">{log.action}</td>
                      <td className="py-2 pr-3">
                        {log.targetType}:{log.targetId.slice(0, 10)}
                      </td>
                      <td className="py-2 pr-3 font-mono text-[11px] text-muted-foreground">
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
