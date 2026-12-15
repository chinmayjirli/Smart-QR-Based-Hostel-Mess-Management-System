"use client";

import React, { useCallback, useEffect, useState } from "react";
import { MealType, PaymentMode } from "@prisma/client";
import QRCode from "qrcode";
import { StudentShell } from "@/components/layout/student-shell";
import { RealtimeBridge } from "@/components/realtime/realtime-provider";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatInr } from "@/lib/money/paise";
import { toIstDateString } from "@/lib/time/ist";

interface GuestBookingDto {
  id: string;
  mealDate: string;
  mealType: MealType;
  guestCount: number;
  servedCount: number;
  amountPaise: number;
  paymentMode: PaymentMode;
  qrTokens: Array<{ code: string; token: string; secondsRemaining: number }>;
}

export default function StudentGuestsPage() {
  const [bookings, setBookings] = useState<GuestBookingDto[]>([]);
  const [qrMap, setQrMap] = useState<Record<string, string>>({});
  const [mealDate, setMealDate] = useState(() => toIstDateString());
  const [mealType, setMealType] = useState<MealType>(MealType.LUNCH);
  const [guestCount, setGuestCount] = useState(1);
  const [paymentMode, setPaymentMode] = useState<PaymentMode>(PaymentMode.UPI);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const loadBookings = useCallback(async () => {
    try {
      const res = await fetch("/api/student/guests");
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as { error?: { message: string } };
        setError(errJson.error?.message ?? "Unable to load guest bookings.");
        return;
      }
      const json = (await res.json()) as { bookings?: GuestBookingDto[] };
      const list = json.bookings ?? [];
      setBookings(list);

      const nextMap: Record<string, string> = {};
      for (const b of list) {
        for (const qt of b.qrTokens) {
          nextMap[qt.code] = await QRCode.toDataURL(qt.token, { width: 160, margin: 1 });
        }
      }
      setQrMap(nextMap);
    } catch {
      setError("Network error while loading guest bookings.");
    }
  }, []);

  useEffect(() => {
    void loadBookings();
  }, [loadBookings]);

  const handleBook = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/student/guests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mealDate, mealType, guestCount, paymentMode }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: { message: string } };
      if (!res.ok) return setError(json.error?.message ?? "Guest booking failed.");
      setMessage("Pre-booked veg guest pass(es) created.");
      await loadBookings();
    } catch {
      setError("Network error while creating guest booking.");
    }
  };

  return (
    <StudentShell approved>
      <RealtimeBridge
        events={[
          "guest.booked",
          "guest.served",
          "meal.closed",
          "meal.reopened",
          "settings.updated",
          "student.suspended",
        ]}
        onEvent={(evt) => {
          if (evt.eventType === "student.suspended") {
            window.location.assign("/pending");
            return;
          }
          void loadBookings();
        }}
        onResync={() => void loadBookings()}
      />
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Pre-Book Veg Guest Meals</CardTitle>
            <CardDescription>
              Book up to the per-meal limit before the 2-hour guest cut-off. Each guest receives
              their own QR code.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {error && <Alert variant="destructive">{error}</Alert>}
            {message && <Alert variant="success">{message}</Alert>}

            <form onSubmit={handleBook} className="grid gap-3 sm:grid-cols-5">
              <div>
                <Label>Date (IST)</Label>
                <Input
                  type="date"
                  value={mealDate}
                  onChange={(e) => setMealDate(e.target.value)}
                  required
                />
              </div>
              <div>
                <Label>Meal</Label>
                <select
                  className="mt-1 flex h-10 w-full rounded-md border border-input bg-background px-2 text-sm"
                  value={mealType}
                  onChange={(e) => setMealType(e.target.value as MealType)}
                >
                  <option value={MealType.BREAKFAST}>Breakfast</option>
                  <option value={MealType.LUNCH}>Lunch</option>
                  <option value={MealType.DINNER}>Dinner</option>
                </select>
              </div>
              <div>
                <Label>Guests</Label>
                <Input
                  type="number"
                  min={1}
                  max={10}
                  value={guestCount}
                  onChange={(e) => setGuestCount(Number(e.target.value))}
                />
              </div>
              <div>
                <Label>Payment Mode</Label>
                <select
                  className="mt-1 flex h-10 w-full rounded-md border border-input bg-background px-2 text-sm"
                  value={paymentMode}
                  onChange={(e) => setPaymentMode(e.target.value as PaymentMode)}
                >
                  <option value={PaymentMode.UPI}>UPI</option>
                  <option value={PaymentMode.CASH}>CASH</option>
                </select>
              </div>
              <div className="flex items-end">
                <Button type="submit">Book Guests</Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <div className="grid gap-4">
          {bookings.map((b) => (
            <Card key={b.id}>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-base">
                    {b.mealDate} &middot; {b.mealType}
                  </CardTitle>
                  <Badge variant="outline">
                    {b.servedCount}/{b.guestCount} Served &middot; {formatInr(b.amountPaise)}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-4">
                {b.qrTokens.map((qt, idx) => (
                  <div key={qt.code} className="rounded-lg border p-2 text-center text-xs">
                    <p className="mb-1 font-medium">Guest #{idx + 1}</p>
                    {qrMap[qt.code] && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={qrMap[qt.code]} alt={`Guest ${idx + 1} QR`} className="h-32 w-32" />
                    )}
                  </div>
                ))}
                {b.qrTokens.length === 0 && (
                  <p className="text-xs text-muted-foreground">All guest passes served.</p>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    </StudentShell>
  );
}
