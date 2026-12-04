"use client";

import React, { useCallback, useEffect, useState } from "react";
import { StudentShell } from "@/components/layout/student-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatIstDateTime } from "@/lib/time/ist";

interface NotificationDto {
  id: string;
  title: string;
  body: string;
  channel: string;
  readAt: string | null;
  createdAt: string;
}

export default function StudentNotificationsPage() {
  const [items, setItems] = useState<NotificationDto[]>([]);

  const load = useCallback(async () => {
    const res = await fetch("/api/student/notifications");
    const json = (await res.json()) as { notifications?: NotificationDto[] };
    setItems(json.notifications ?? []);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const markRead = async (notificationId: string) => {
    await fetch("/api/student/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notificationId }),
    });
    await load();
  };

  return (
    <StudentShell approved>
      <Card>
        <CardHeader>
          <CardTitle>Notifications</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {items.map((n) => (
            <div key={n.id} className="rounded-lg border p-3 text-sm space-y-1">
              <div className="flex items-center justify-between gap-2">
                <strong>{n.title}</strong>
                <div className="flex items-center gap-2">
                  <Badge variant={n.readAt ? "outline" : "warning"}>
                    {n.readAt ? "Read" : "New"}
                  </Badge>
                  {!n.readAt && (
                    <Button size="sm" variant="ghost" onClick={() => markRead(n.id)}>
                      Mark Read
                    </Button>
                  )}
                </div>
              </div>
              <p className="text-muted-foreground">{n.body}</p>
              <p className="text-xs text-muted-foreground">
                {formatIstDateTime(new Date(n.createdAt))}
              </p>
            </div>
          ))}
          {items.length === 0 && (
            <p className="py-4 text-center text-sm text-muted-foreground">No notifications yet.</p>
          )}
        </CardContent>
      </Card>
    </StudentShell>
  );
}
