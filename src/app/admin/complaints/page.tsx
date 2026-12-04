"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AdminShell } from "@/components/layout/admin-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatIstDateTime } from "@/lib/time/ist";

interface ComplaintDto {
  id: string;
  subject: string;
  message: string;
  isReadByAdmin: boolean;
  createdAt: string;
  student: {
    messId: string | null;
    usn: string | null;
    roomNumber: string;
    user: { name: string };
  };
}

export default function AdminComplaintsPage() {
  const [complaints, setComplaints] = useState<ComplaintDto[]>([]);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/complaints");
    const json = (await res.json()) as { complaints?: ComplaintDto[] };
    setComplaints(json.complaints ?? []);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const markRead = async (id: string) => {
    await fetch(`/api/admin/complaints/${id}/read`, { method: "POST" });
    await load();
  };

  return (
    <AdminShell>
      <Card>
        <CardHeader>
          <CardTitle>Student Complaints &amp; Feedback</CardTitle>
          <CardDescription>
            Private admin inbox. Students see no read status or notifications.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {complaints.map((c) => (
            <div key={c.id} className="rounded-lg border p-4 text-sm space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong>{c.subject}</strong>
                <div className="flex items-center gap-2">
                  <Badge variant={c.isReadByAdmin ? "outline" : "warning"}>
                    {c.isReadByAdmin ? "Read" : "Unread"}
                  </Badge>
                  {!c.isReadByAdmin && (
                    <Button size="sm" variant="outline" onClick={() => markRead(c.id)}>
                      Mark as Read
                    </Button>
                  )}
                </div>
              </div>
              <p className="text-muted-foreground">{c.message}</p>
              <p className="text-xs text-muted-foreground">
                From: {c.student.user.name} ({c.student.messId ?? c.student.usn ?? "N/A"}, Room{" "}
                {c.student.roomNumber}) &middot; {formatIstDateTime(new Date(c.createdAt))}
              </p>
            </div>
          ))}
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
