"use client";

import React, { useState } from "react";
import { StudentShell } from "@/components/layout/student-shell";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function StudentComplaintsPage() {
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSent(false);
    const res = await fetch("/api/student/complaints", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subject, message }),
    });
    const json = (await res.json()) as { error?: { message: string } };
    if (!res.ok) return setError(json.error?.message ?? "Could not send complaint.");
    setSent(true);
    setSubject("");
    setMessage("");
  };

  return (
    <StudentShell approved>
      <div className="mx-auto max-w-lg">
        <Card>
          <CardHeader>
            <CardTitle>Submit Mess Complaint / Suggestion</CardTitle>
            <CardDescription>
              Messages are sent directly to the mess administration.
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
      </div>
    </StudentShell>
  );
}
