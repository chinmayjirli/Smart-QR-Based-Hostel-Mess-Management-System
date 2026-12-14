"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ComplaintStatus } from "@prisma/client";
import { AdminShell } from "@/components/layout/admin-shell";
import { RealtimeBridge } from "@/components/realtime/realtime-provider";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatIstDateTime } from "@/lib/time/ist";

interface ComplaintDto {
  id: string;
  subject: string;
  message: string;
  status: ComplaintStatus;
  adminResponse: string | null;
  isReadByAdmin: boolean;
  resolvedAt: string | null;
  createdAt: string;
  student: {
    messId: string | null;
    usn: string | null;
    roomNumber: string;
    user: { name: string };
  };
}

const STATUS_BADGE: Record<
  ComplaintStatus,
  { label: string; variant: "warning" | "outline" | "success" }
> = {
  OPEN: { label: "Open", variant: "warning" },
  IN_REVIEW: { label: "In Review", variant: "outline" },
  RESOLVED: { label: "Resolved", variant: "success" },
};

export default function AdminComplaintsPage() {
  const [complaints, setComplaints] = useState<ComplaintDto[]>([]);
  const [draftResponses, setDraftResponses] = useState<Record<string, string>>({});
  const [draftStatuses, setDraftStatuses] = useState<Record<string, ComplaintStatus>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/complaints", { cache: "no-store" });
    if (!res.ok) return;
    const json = (await res.json()) as { complaints?: ComplaintDto[] };
    const list = json.complaints ?? [];
    setComplaints(list);
    setDraftResponses((prev) => {
      const next = { ...prev };
      for (const c of list) {
        if (next[c.id] === undefined) {
          next[c.id] = c.adminResponse ?? "";
        }
      }
      return next;
    });
    setDraftStatuses((prev) => {
      const next = { ...prev };
      for (const c of list) {
        if (next[c.id] === undefined) {
          next[c.id] = c.status;
        }
      }
      return next;
    });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const markRead = async (id: string) => {
    await fetch(`/api/admin/complaints/${id}/read`, { method: "POST" });
    await load();
  };

  const handleUpdateStatus = async (id: string) => {
    setSavingId(id);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/complaints/${id}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: draftStatuses[id] ?? ComplaintStatus.IN_REVIEW,
          adminResponse: draftResponses[id] ?? "",
        }),
      });
      const json = (await res.json()) as { error?: { message: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Could not update complaint.");
        return;
      }
      setNotice("Complaint status updated and student notified in real time.");
      await load();
    } finally {
      setSavingId(null);
    }
  };

  return (
    <AdminShell>
      <RealtimeBridge
        events={["complaint.submitted", "complaint.updated"]}
        onEvent={(evt) => {
          setHighlightedId(evt.entityId);
          setTimeout(() => setHighlightedId(null), 2000);
          void load();
        }}
        onResync={() => void load()}
      />
      <Card>
        <CardHeader>
          <CardTitle>Student Complaints &amp; Feedback</CardTitle>
          <CardDescription>
            Review incoming complaints, update resolution status, and send responses live to the
            student&apos;s portal.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {error && <Alert variant="destructive">{error}</Alert>}
          {notice && <Alert variant="success">{notice}</Alert>}
          {complaints.map((c) => {
            const statusMeta = STATUS_BADGE[c.status] ?? STATUS_BADGE.OPEN;
            return (
              <div
                key={c.id}
                data-testid={`admin-complaint-${c.id}`}
                className={`rounded-lg border p-4 text-sm space-y-2.5 transition-all duration-300 ${
                  highlightedId === c.id ? "ring-2 ring-light-primary/40 bg-light-primary-soft/20" : ""
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong>{c.subject}</strong>
                  <div className="flex items-center gap-2">
                    <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
                    <Badge variant={c.isReadByAdmin ? "outline" : "warning"}>
                      {c.isReadByAdmin ? "Read" : "Unread"}
                    </Badge>
                    {!c.isReadByAdmin && (
                      <Button size="sm" variant="outline" onClick={() => void markRead(c.id)}>
                        Mark as Read
                      </Button>
                    )}
                  </div>
                </div>
                <p className="text-muted-foreground">{c.message}</p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  From: {c.student.user.name} ({c.student.messId ?? c.student.usn ?? "N/A"}, Room{" "}
                  {c.student.roomNumber}) &middot; {formatIstDateTime(new Date(c.createdAt))}
                </p>

                <div className="grid gap-2 sm:grid-cols-12 pt-1 border-t">
                  <div className="sm:col-span-3">
                    <select
                      aria-label={`Status for ${c.subject}`}
                      className="flex h-9 w-full rounded-md border border-input bg-background px-2 text-xs"
                      value={draftStatuses[c.id] ?? c.status}
                      onChange={(e) =>
                        setDraftStatuses((prev) => ({
                          ...prev,
                          [c.id]: e.target.value as ComplaintStatus,
                        }))
                      }
                    >
                      <option value={ComplaintStatus.OPEN}>Open</option>
                      <option value={ComplaintStatus.IN_REVIEW}>In Review</option>
                      <option value={ComplaintStatus.RESOLVED}>Resolved</option>
                    </select>
                  </div>
                  <div className="sm:col-span-7">
                    <input
                      type="text"
                      placeholder="Write admin response visible to student..."
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-xs"
                      value={draftResponses[c.id] ?? ""}
                      onChange={(e) =>
                        setDraftResponses((prev) => ({ ...prev, [c.id]: e.target.value }))
                      }
                    />
                  </div>
                  <div className="sm:col-span-2 flex justify-end">
                    <Button
                      size="sm"
                      disabled={savingId === c.id}
                      onClick={() => void handleUpdateStatus(c.id)}
                      className="w-full"
                    >
                      {savingId === c.id ? "Saving..." : "Update"}
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
          {complaints.length === 0 && (
            <p className="py-4 text-center text-sm text-muted-foreground">
              No student complaints submitted.
            </p>
          )}
        </CardContent>
      </Card>
    </AdminShell>
  );
}
