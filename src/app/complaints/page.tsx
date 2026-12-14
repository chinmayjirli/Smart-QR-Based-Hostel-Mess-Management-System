"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ComplaintStatus } from "@prisma/client";
import { StudentShell } from "@/components/layout/student-shell";
import { RealtimeBridge } from "@/components/realtime/realtime-provider";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatIstDateTime } from "@/lib/time/ist";

interface StudentComplaintDto {
  id: string;
  subject: string;
  message: string;
  status: ComplaintStatus;
  adminResponse: string | null;
  resolvedAt: string | null;
  createdAt: string;
}

const STATUS_BADGE: Record<
  ComplaintStatus,
  { label: string; variant: "warning" | "outline" | "success" }
> = {
  OPEN: { label: "Open", variant: "warning" },
  IN_REVIEW: { label: "In Review", variant: "outline" },
  RESOLVED: { label: "Resolved", variant: "success" },
};

export default function StudentComplaintsPage() {
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [complaints, setComplaints] = useState<StudentComplaintDto[]>([]);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);

  const loadComplaints = useCallback(async () => {
    try {
      const res = await fetch("/api/student/complaints", { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as { complaints?: StudentComplaintDto[] };
      setComplaints(json.complaints ?? []);
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    void loadComplaints();
  }, [loadComplaints]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSent(false);
    const res = await fetch("/api/student/complaints", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subject, message }),
    });
    const json = (await res.json()) as {
      complaint?: StudentComplaintDto;
      error?: { message: string };
    };
    if (!res.ok) return setError(json.error?.message ?? "Could not send complaint.");
    setSent(true);
    setSubject("");
    setMessage("");
    if (json.complaint) {
      setHighlightedId(json.complaint.id);
      setTimeout(() => setHighlightedId(null), 1800);
    }
    await loadComplaints();
  };

  return (
    <StudentShell approved>
      <RealtimeBridge
        events={["complaint.submitted", "complaint.updated", "notification.created"]}
        onEvent={(evt) => {
          if (evt.entityType === "Complaint") {
            setHighlightedId(evt.entityId);
            setTimeout(() => setHighlightedId(null), 1800);
          }
          void loadComplaints();
        }}
        onResync={() => void loadComplaints()}
      />
      <div className="mx-auto max-w-3xl space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Submit Mess Complaint / Suggestion</CardTitle>
            <CardDescription>
              Messages are sent directly to the mess administration. Status updates and responses
              appear live below.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {error && <Alert variant="destructive">{error}</Alert>}
            {sent && (
              <Alert variant="success">Your message has been delivered to the mess admin.</Alert>
            )}
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="subject">Subject</Label>
                <Input
                  id="subject"
                  required
                  minLength={3}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="msg">Message</Label>
                <textarea
                  id="msg"
                  rows={4}
                  required
                  minLength={5}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                />
              </div>
              <Button type="submit">Send to Admin</Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>My Submitted Complaints</CardTitle>
            <CardDescription>Track admin review status and responses in real time.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {complaints.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">
                No complaints submitted yet.
              </p>
            ) : (
              complaints.map((c) => {
                const badge = STATUS_BADGE[c.status] ?? STATUS_BADGE.OPEN;
                return (
                  <div
                    key={c.id}
                    data-testid={`student-complaint-${c.id}`}
                    className={`rounded-lg border p-3.5 text-sm space-y-2 transition-all duration-300 ${
                      highlightedId === c.id ? "ring-2 ring-light-primary/40 bg-light-primary-soft/15" : ""
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <strong>{c.subject}</strong>
                      <Badge variant={badge.variant}>{badge.label}</Badge>
                    </div>
                    <p className="text-muted-foreground">{c.message}</p>
                    {c.adminResponse ? (
                      <div className="rounded bg-light-surface-subtle border border-light-outline-variant p-2.5 text-xs space-y-0.5">
                        <span className="font-semibold text-light-on-surface">Admin Response:</span>
                        <p className="text-light-on-surface-variant">{c.adminResponse}</p>
                      </div>
                    ) : null}
                    <p className="text-xs text-muted-foreground tabular-nums">
                      Submitted {formatIstDateTime(new Date(c.createdAt))}
                      {c.resolvedAt
                        ? ` · Resolved ${formatIstDateTime(new Date(c.resolvedAt))}`
                        : ""}
                    </p>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      </div>
    </StudentShell>
  );
}
