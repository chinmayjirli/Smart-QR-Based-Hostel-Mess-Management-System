"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "motion/react";
import { StudentShell } from "@/components/layout/student-shell";
import { MM_EASE } from "@/components/motion/student-motion";
import { RealtimeBridge } from "@/components/realtime/realtime-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatIstDateTime } from "@/lib/time/ist";

interface NotificationDto {
  id: string;
  title: string;
  body: string;
  channel: string;
  payloadJson?: { href?: string } | null;
  readAt: string | null;
  createdAt: string;
}

export default function StudentNotificationsPage() {
  const router = useRouter();
  const [items, setItems] = useState<NotificationDto[]>([]);

  const load = useCallback(async () => {
    const res = await fetch("/api/student/notifications", { cache: "no-store" });
    if (!res.ok) return;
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

  const markAllRead = async () => {
    await fetch("/api/student/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "mark_all_read" }),
    });
    await load();
  };

  const unreadCount = items.filter((n) => !n.readAt).length;

  return (
    <StudentShell approved>
      <RealtimeBridge
        events={["notification.created", "notification.read"]}
        onEvent={() => void load()}
        onResync={() => void load()}
      />
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle>Notifications {unreadCount > 0 ? `(${unreadCount} unread)` : ""}</CardTitle>
          {unreadCount > 0 ? (
            <Button size="sm" variant="outline" onClick={() => void markAllRead()}>
              Mark All Read
            </Button>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-3">
          {items.map((n, idx) => {
            const href = n.payloadJson?.href;
            return (
              <motion.div
                key={n.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                whileHover={{ y: -1 }}
                transition={{ delay: Math.min(idx * 0.03, 0.3), duration: 0.2, ease: MM_EASE }}
                className={`rounded-lg border p-3 text-sm space-y-1 transition hover:shadow-xs ${
                  n.readAt ? "" : "border-light-primary/40 bg-light-primary-soft/15"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <strong>{n.title}</strong>
                  <div className="flex items-center gap-2">
                    <Badge variant={n.readAt ? "outline" : "warning"}>
                      {n.readAt ? "Read" : "New"}
                    </Badge>
                    {!n.readAt && (
                      <Button size="sm" variant="ghost" onClick={() => void markRead(n.id)}>
                        Mark Read
                      </Button>
                    )}
                    {href ? (
                      <Button size="sm" variant="ghost" onClick={() => router.push(href)}>
                        Open
                      </Button>
                    ) : null}
                  </div>
                </div>
                <p className="text-muted-foreground">{n.body}</p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {formatIstDateTime(new Date(n.createdAt))}
                </p>
              </motion.div>
            );
          })}
          {items.length === 0 && (
            <p className="py-4 text-center text-sm text-muted-foreground">No notifications yet.</p>
          )}
        </CardContent>
      </Card>
    </StudentShell>
  );
}
