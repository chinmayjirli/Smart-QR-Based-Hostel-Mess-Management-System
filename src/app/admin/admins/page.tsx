"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AdminShell } from "@/components/layout/admin-shell";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface AdminUserDto {
  id: string;
  email: string;
  name: string;
  isActive: boolean;
  lastLoginAt: string | null;
}

export default function AdminManagementPage() {
  const router = useRouter();
  const [admins, setAdmins] = useState<AdminUserDto[]>([]);
  const [adminPassword, setAdminPassword] = useState("");
  const [otpRequested, setOtpRequested] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const loadAdmins = useCallback(async () => {
    const res = await fetch("/api/admin/admins");
    if (res.status === 401 || res.status === 403) {
      router.push("/admin/login");
      return;
    }
    const json = (await res.json()) as { admins?: AdminUserDto[] };
    setAdmins(json.admins ?? []);
  }, [router]);

  useEffect(() => {
    void loadAdmins();
  }, [loadAdmins]);

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    const res = await fetch("/api/admin/admins/request-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ adminPassword }),
    });
    const json = (await res.json()) as { message?: string; error?: { message: string } };
    if (!res.ok) return setError(json.error?.message ?? "Password verification failed.");
    setOtpRequested(true);
    setMessage(json.message ?? "OTP sent.");
  };

  const handleCreateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    const res = await fetch("/api/admin/admins", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        adminPassword,
        otpCode,
        name: newName,
        email: newEmail,
        password: newPassword,
      }),
    });
    const json = (await res.json()) as { error?: { message: string } };
    if (!res.ok) return setError(json.error?.message ?? "Failed to add admin.");
    setMessage("New admin added.");
    setOtpRequested(false);
    setOtpCode("");
    setNewName("");
    setNewEmail("");
    setNewPassword("");
    setAdminPassword("");
    await loadAdmins();
  };

  const handleToggleActive = async (targetId: string, nextActive: boolean) => {
    const pwd = window.prompt("Re-enter your admin password to confirm:");
    if (!pwd) return;
    setError(null);
    const res = await fetch(`/api/admin/admins/${targetId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ adminPassword: pwd, isActive: nextActive }),
    });
    const json = (await res.json()) as { error?: { message: string } };
    if (!res.ok) return setError(json.error?.message ?? "Action rejected.");
    setMessage("Admin status updated.");
    await loadAdmins();
  };

  return (
    <AdminShell>
      <div className="space-y-6">
        <h1 className="text-2xl font-bold tracking-tight">Admin Access Management</h1>
        {error && <Alert variant="destructive">{error}</Alert>}
        {message && <Alert variant="success">{message}</Alert>}

        <Card>
          <CardHeader>
            <CardTitle>Add Another Admin</CardTitle>
            <CardDescription>
              Requires your password re-entry and a 6-digit email OTP confirmation.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {!otpRequested ? (
              <form onSubmit={handleRequestOtp} className="flex flex-wrap items-end gap-3">
                <div className="w-full max-w-xs space-y-1.5">
                  <Label>Your Current Admin Password</Label>
                  <Input
                    type="password"
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    required
                  />
                </div>
                <Button type="submit">Verify Password &amp; Send OTP</Button>
              </form>
            ) : (
              <form onSubmit={handleCreateAdmin} className="grid gap-3 sm:grid-cols-4">
                <div>
                  <Label>Your Email OTP</Label>
                  <Input
                    inputMode="numeric"
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <Label>New Admin Name</Label>
                  <Input value={newName} onChange={(e) => setNewName(e.target.value)} required />
                </div>
                <div>
                  <Label>New Admin Email</Label>
                  <Input
                    type="email"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <Label>Initial Password (min 8)</Label>
                  <Input
                    type="password"
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    required
                  />
                </div>
                <div className="flex gap-2 sm:col-span-4">
                  <Button type="submit">Create Admin</Button>
                  <Button type="button" variant="outline" onClick={() => setOtpRequested(false)}>
                    Cancel
                  </Button>
                </div>
              </form>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Administrators ({admins.length})</CardTitle>
            <CardDescription>
              The last active admin can never be removed or deactivated.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {admins.map((a) => (
              <div
                key={a.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3"
              >
                <div>
                  <p className="font-medium">{a.name}</p>
                  <p className="text-xs text-muted-foreground">{a.email}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={a.isActive ? "success" : "destructive"}>
                    {a.isActive ? "Active" : "Inactive"}
                  </Badge>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleToggleActive(a.id, !a.isActive)}
                  >
                    {a.isActive ? "Deactivate" : "Reactivate"}
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </AdminShell>
  );
}
