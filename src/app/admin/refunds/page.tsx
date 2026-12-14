"use client";

import React, { useCallback, useEffect, useState } from "react";
import { RefundStatus } from "@prisma/client";
import { AdminShell } from "@/components/layout/admin-shell";
import { RealtimeBridge } from "@/components/realtime/realtime-provider";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatInr } from "@/lib/money/paise";

interface RefundRowDto {
  studentProfileId: string;
  messId: string | null;
  usn: string | null;
  name: string;
  email: string;
  approvalStatus: string;
  amountPaise: number;
  status: RefundStatus;
  referenceNote: string | null;
}

export default function AdminRefundsPage() {
  const [term, setTerm] = useState<{
    id: string;
    name: string;
    startDate: string;
    endDate: string;
  } | null>(null);
  const [rows, setRows] = useState<RefundRowDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/refunds");
    const json = (await res.json()) as {
      term?: { id: string; name: string; startDate: string; endDate: string };
      rows?: RefundRowDto[];
      error?: { message: string };
    };
    if (!res.ok) return setError(json.error?.message ?? "Could not load refunds.");
    setTerm(json.term ?? null);
    setRows(json.rows ?? []);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const markRefunded = async (studentProfileId: string) => {
    if (!term) return;
    const ref = window.prompt("Enter immutable refund payment reference (UPI/Receipt #):");
    if (!ref || ref.trim().length < 2) return;
    setError(null);
    const res = await fetch("/api/admin/refunds/mark-paid", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ termId: term.id, studentProfileId, referenceNote: ref }),
    });
    const json = (await res.json()) as { error?: { message: string } };
    if (!res.ok) return setError(json.error?.message ?? "Failed to mark refunded.");
    setMessage("Refund marked paid (immutable).");
    await load();
  };

  return (
    <AdminShell>
      <RealtimeBridge
        events={[
          "meal.cancelled",
          "meal.uncancelled",
          "meal.closed",
          "refund.paid",
          "subscription.updated",
          "student.approved",
          "student.suspended",
        ]}
        onEvent={() => void load()}
        onResync={() => void load()}
      />
      <div className="space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-light-outline-variant pb-4">
          <div>
            <h1 className="font-headline text-2xl font-bold tracking-tight text-light-on-surface sm:text-3xl">
              End-of-Term Refund Settlement
            </h1>
            {term && (
              <p className="font-body text-sm text-light-on-surface-variant tabular-nums">
                {term.name}: {term.startDate} to {term.endDate} (IST)
              </p>
            )}
          </div>
          {term && (
            <a
              href={`/api/admin/refunds?termId=${term.id}&format=csv`}
              className="inline-flex h-9 items-center rounded border border-light-outline-variant bg-light-surface px-4 font-label text-xs font-semibold text-light-on-surface shadow-sm hover:bg-light-surface-container-low"
            >
              Export Refund CSV
            </a>
          )}
        </header>

        {error && <Alert variant="destructive">{error}</Alert>}
        {message && <Alert variant="success">{message}</Alert>}

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Students with Refund Credit ({rows.length})</CardTitle>
            <CardDescription>
              Suspended students retain earned credit for admin decision at settlement.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {rows.map((r) => (
              <div
                key={r.studentProfileId}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-sm"
              >
                <div>
                  <p className="font-medium">
                    {r.name} ({r.messId ?? "—"}) &middot; {r.approvalStatus}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {r.usn ?? "—"} &middot; {r.email}
                  </p>
                  {r.referenceNote && (
                    <p className="text-xs text-muted-foreground">Ref: {r.referenceNote}</p>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  <strong>{formatInr(r.amountPaise)}</strong>
                  <Badge variant={r.status === RefundStatus.REFUNDED ? "success" : "warning"}>
                    {r.status}
                  </Badge>
                  {r.status === RefundStatus.PENDING && (
                    <Button size="sm" onClick={() => markRefunded(r.studentProfileId)}>
                      Mark Refunded
                    </Button>
                  )}
                </div>
              </div>
            ))}
            {rows.length === 0 && (
              <p className="py-4 text-center text-sm text-muted-foreground">
                No refund credits for the active term.
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </AdminShell>
  );
}
