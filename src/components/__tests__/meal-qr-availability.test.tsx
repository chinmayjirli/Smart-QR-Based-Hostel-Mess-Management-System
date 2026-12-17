import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MealType, QrPassStatus } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { istDateTimeToUtcDate } from "@/lib/time/ist";

vi.mock("qrcode", () => ({
  default: {
    toDataURL: vi.fn(async (token: string) => `data:image/png;base64,MOCK_QR_${token}`),
  },
}));

import { MealQrAvailabilityCard } from "@/components/qr/meal-qr-availability-card";

describe("MealQrAvailabilityCard — Cutoff & Clock Manipulation UI Tests", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("shows QR Not Available Yet before cutoff, never requests a QR token, and ignores forged client Date.now()", async () => {
    const mealDate = "2026-12-10";
    // Real server time: 08:00 IST (after Breakfast 03:30 cutoff, BEFORE Lunch 08:30 & Dinner 16:00 cutoffs)
    const serverTimeMs = istDateTimeToUtcDate(mealDate, 8 * 60).getTime();

    // Manipulate browser Date.now() +8 hours ahead (16:00 IST) -> client clock claims Lunch & Dinner cutoffs passed
    vi.spyOn(Date, "now").mockReturnValue(serverTimeMs + 8 * 60 * 60 * 1000);

    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        mealDate,
        serverTimeMs,
        todayIst: mealDate,
        eligible: true,
        ineligibleReason: null,
        recommendedMealType: MealType.LUNCH,
        meals: [
          {
            mealDate,
            mealType: MealType.BREAKFAST,
            label: "Breakfast",
            timingIst: "7:30 AM – 10:30 AM IST",
            cutoffUtc: istDateTimeToUtcDate(mealDate, 210).toISOString(),
            cutoffIstLabel: "10 Dec 2026, 3:30 am IST",
            windowStartUtc: istDateTimeToUtcDate(mealDate, 450).toISOString(),
            windowEndUtc: istDateTimeToUtcDate(mealDate, 630).toISOString(),
            availabilityStatus: "READY",
            passStatus: null,
            servedAt: null,
            statusMessage: "Your Breakfast QR Pass is Ready.",
            canOpenQr: true,
          },
          {
            mealDate,
            mealType: MealType.LUNCH,
            label: "Lunch",
            timingIst: "12:30 PM – 3:00 PM IST",
            cutoffUtc: istDateTimeToUtcDate(mealDate, 510).toISOString(),
            cutoffIstLabel: "10 Dec 2026, 8:30 am IST",
            windowStartUtc: istDateTimeToUtcDate(mealDate, 750).toISOString(),
            windowEndUtc: istDateTimeToUtcDate(mealDate, 900).toISOString(),
            availabilityStatus: "BEFORE_CUTOFF",
            passStatus: null,
            servedAt: null,
            statusMessage: "Your QR pass will be available after the booking cutoff.",
            canOpenQr: false,
          },
          {
            mealDate,
            mealType: MealType.DINNER,
            label: "Dinner",
            timingIst: "8:00 PM – 9:30 PM IST",
            cutoffUtc: istDateTimeToUtcDate(mealDate, 960).toISOString(),
            cutoffIstLabel: "10 Dec 2026, 4:00 pm IST",
            windowStartUtc: istDateTimeToUtcDate(mealDate, 1200).toISOString(),
            windowEndUtc: istDateTimeToUtcDate(mealDate, 1290).toISOString(),
            availabilityStatus: "BEFORE_CUTOFF",
            passStatus: null,
            servedAt: null,
            statusMessage: "Your QR pass will be available after the booking cutoff.",
            canOpenQr: false,
          },
        ],
      }),
    } as Response);

    render(<MealQrAvailabilityCard messId="MESS-0001" isOfflineSnapshot={false} />);

    await waitFor(() => {
      expect(screen.getByText("QR Not Available Yet")).toBeTruthy();
    });

    expect(
      screen.getByText("Your QR pass will be available after the booking cutoff.")
    ).toBeTruthy();
    expect(screen.getByText(/Cut-off: 10 Dec 2026, 8:30 am IST/i)).toBeTruthy();
    // Never displays any QR image or sends POST /api/student/qr while BEFORE_CUTOFF
    expect(screen.queryByRole("img")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/student/qr");
  });

  it("displays Lunch QR Pass when ready and locks Dinner independently before Dinner cutoff", async () => {
    const mealDate = "2026-12-10";
    // 12:45:20 IST -> 10s left in 30s rotation window (rotating-soon)
    const serverTimeMs = istDateTimeToUtcDate(mealDate, 12 * 60 + 45).getTime() + 20_000;
    vi.spyOn(Date, "now").mockReturnValue(serverTimeMs);

    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      if (init?.method === "POST") {
        return {
          ok: true,
          json: async () => ({
            pass: {
              id: "pass-lunch-1",
              code: "lunchcode1234",
              secret: "0123456789abcdef0123456789abcdef",
              status: QrPassStatus.ISSUED,
              mealDate,
              mealType: MealType.LUNCH,
              servedAt: null,
            },
            rotatingToken: "v1.lunchcode1234.12345.0123456789abcdef",
            secondsRemaining: 25,
            serverTimeMs,
          }),
        } as Response;
      }

      return {
        ok: true,
        json: async () => ({
          mealDate,
          serverTimeMs,
          todayIst: mealDate,
          eligible: true,
          ineligibleReason: null,
          recommendedMealType: MealType.LUNCH,
          meals: [
            {
              mealDate,
              mealType: MealType.BREAKFAST,
              label: "Breakfast",
              timingIst: "7:30 AM – 10:30 AM IST",
              cutoffUtc: istDateTimeToUtcDate(mealDate, 210).toISOString(),
              cutoffIstLabel: "10 Dec 2026, 3:30 am IST",
              windowStartUtc: istDateTimeToUtcDate(mealDate, 450).toISOString(),
              windowEndUtc: istDateTimeToUtcDate(mealDate, 630).toISOString(),
              availabilityStatus: "WINDOW_ENDED",
              passStatus: QrPassStatus.NO_SHOW,
              servedAt: null,
              statusMessage: "This meal serving window has already ended.",
              canOpenQr: false,
            },
            {
              mealDate,
              mealType: MealType.LUNCH,
              label: "Lunch",
              timingIst: "12:30 PM – 3:00 PM IST",
              cutoffUtc: istDateTimeToUtcDate(mealDate, 510).toISOString(),
              cutoffIstLabel: "10 Dec 2026, 8:30 am IST",
              windowStartUtc: istDateTimeToUtcDate(mealDate, 750).toISOString(),
              windowEndUtc: istDateTimeToUtcDate(mealDate, 900).toISOString(),
              availabilityStatus: "READY",
              passStatus: QrPassStatus.ISSUED,
              servedAt: null,
              statusMessage: "Your Lunch QR Pass is Ready.",
              canOpenQr: true,
            },
            {
              mealDate,
              mealType: MealType.DINNER,
              label: "Dinner",
              timingIst: "8:00 PM – 9:30 PM IST",
              cutoffUtc: istDateTimeToUtcDate(mealDate, 960).toISOString(),
              cutoffIstLabel: "10 Dec 2026, 4:00 pm IST",
              windowStartUtc: istDateTimeToUtcDate(mealDate, 1200).toISOString(),
              windowEndUtc: istDateTimeToUtcDate(mealDate, 1290).toISOString(),
              availabilityStatus: "BEFORE_CUTOFF",
              passStatus: null,
              servedAt: null,
              statusMessage: "Your QR pass will be available after the booking cutoff.",
              canOpenQr: false,
            },
          ],
        }),
      } as Response;
    });

    render(<MealQrAvailabilityCard messId="MESS-0001" isOfflineSnapshot={false} />);

    await waitFor(() => {
      expect(screen.getByText("Your Lunch QR Pass is Ready.")).toBeTruthy();
      expect(screen.getByAltText("Lunch rotating QR pass")).toBeTruthy();
    });

    const openLink = screen.getByRole("link", { name: /Open Lunch QR Pass/i });
    expect(openLink.getAttribute("href")).toBe("/qr?date=2026-12-10&meal=LUNCH");

    // Switch tab to Dinner (BEFORE_CUTOFF) -> QR disappears and Dinner shows cutoff lock
    fireEvent.click(screen.getByRole("tab", { name: /Dinner/i }));

    await waitFor(() => {
      expect(screen.getByText("QR Not Available Yet")).toBeTruthy();
    });
    expect(screen.queryByAltText("Lunch rotating QR pass")).toBeNull();
    expect(screen.getByText(/Cut-off: 10 Dec 2026, 4:00 pm IST/i)).toBeTruthy();
    // POST /api/student/qr was called ONLY once (for Lunch), never for Dinner
    expect(fetchMock.mock.calls.filter((c) => c[1]?.method === "POST")).toHaveLength(1);
  });

  it("renders color-coded 30s countdown ring tones and supports opening/closing FullscreenQrModal via Escape and button", async () => {
    const mealDate = "2026-12-10";
    // 12:45:20 IST -> 10s left in 30s rotation window (rotating-soon)
    const serverTimeMs = istDateTimeToUtcDate(mealDate, 12 * 60 + 45).getTime() + 20_000;
    vi.spyOn(Date, "now").mockReturnValue(serverTimeMs);

    vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      if (init?.method === "POST") {
        return {
          ok: true,
          json: async () => ({
            pass: {
              id: "pass-lunch-2",
              code: "lunchcode5678",
              secret: "0123456789abcdef0123456789abcdef",
              status: QrPassStatus.ISSUED,
              mealDate,
              mealType: MealType.LUNCH,
              servedAt: null,
            },
            rotatingToken: "v1.lunchcode5678.12345.0123456789abcdef",
            secondsRemaining: 10,
            serverTimeMs,
          }),
        } as Response;
      }

      return {
        ok: true,
        json: async () => ({
          mealDate,
          serverTimeMs,
          todayIst: mealDate,
          eligible: true,
          ineligibleReason: null,
          recommendedMealType: MealType.LUNCH,
          meals: [
            {
              mealDate,
              mealType: MealType.LUNCH,
              label: "Lunch",
              timingIst: "12:30 PM – 3:00 PM IST",
              cutoffUtc: istDateTimeToUtcDate(mealDate, 510).toISOString(),
              cutoffIstLabel: "10 Dec 2026, 8:30 am IST",
              windowStartUtc: istDateTimeToUtcDate(mealDate, 750).toISOString(),
              windowEndUtc: istDateTimeToUtcDate(mealDate, 900).toISOString(),
              availabilityStatus: "READY",
              passStatus: QrPassStatus.ISSUED,
              servedAt: null,
              statusMessage: "Your Lunch QR Pass is Ready.",
              canOpenQr: true,
            },
          ],
        }),
      } as Response;
    });

    render(
      <MealQrAvailabilityCard
        messId="MESS-0001"
        studentName="Aarav Patil"
        isOfflineSnapshot={false}
        targetMealDate={mealDate}
        targetMealType={MealType.LUNCH}
      />
    );

    await waitFor(() => {
      expect(screen.getByAltText("Lunch rotating QR pass")).toBeTruthy();
    });

    const ring = screen.getByTestId("qr-countdown-ring");
    expect(ring.getAttribute("data-tone")).toBe("rotating-soon");
    expect(screen.getByText("READY")).toBeTruthy();

    // Open fullscreen modal by tapping QR display
    fireEvent.click(screen.getByRole("button", { name: /Tap to open full-screen QR pass/i }));
    await waitFor(() => {
      expect(screen.getByRole("dialog")).toBeTruthy();
      expect(screen.getByAltText("Full-screen Lunch rotating QR code")).toBeTruthy();
    });

    // Close via Escape key
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    // Re-open and close via close button
    fireEvent.click(screen.getByRole("button", { name: /Tap to open full-screen QR pass/i }));
    await waitFor(() => {
      expect(screen.getByRole("dialog")).toBeTruthy();
    });
    fireEvent.click(screen.getByRole("button", { name: /Close full-screen QR pass/i }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  });

  it("displays USED and EXPIRED state badges clearly without rendering QR images", async () => {
    const mealDate = "2026-12-10";
    const serverTimeMs = istDateTimeToUtcDate(mealDate, 13 * 60).getTime();

    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        mealDate,
        serverTimeMs,
        todayIst: mealDate,
        eligible: true,
        ineligibleReason: null,
        recommendedMealType: MealType.LUNCH,
        meals: [
          {
            mealDate,
            mealType: MealType.BREAKFAST,
            label: "Breakfast",
            timingIst: "7:30 AM – 10:30 AM IST",
            cutoffUtc: istDateTimeToUtcDate(mealDate, 210).toISOString(),
            cutoffIstLabel: "10 Dec 2026, 3:30 am IST",
            windowStartUtc: istDateTimeToUtcDate(mealDate, 450).toISOString(),
            windowEndUtc: istDateTimeToUtcDate(mealDate, 630).toISOString(),
            availabilityStatus: "WINDOW_ENDED",
            passStatus: QrPassStatus.NO_SHOW,
            servedAt: null,
            statusMessage: "This meal serving window has already ended.",
            canOpenQr: false,
          },
          {
            mealDate,
            mealType: MealType.LUNCH,
            label: "Lunch",
            timingIst: "12:30 PM – 3:00 PM IST",
            cutoffUtc: istDateTimeToUtcDate(mealDate, 510).toISOString(),
            cutoffIstLabel: "10 Dec 2026, 8:30 am IST",
            windowStartUtc: istDateTimeToUtcDate(mealDate, 750).toISOString(),
            windowEndUtc: istDateTimeToUtcDate(mealDate, 900).toISOString(),
            availabilityStatus: "SERVED",
            passStatus: QrPassStatus.SERVED,
            servedAt: istDateTimeToUtcDate(mealDate, 12 * 60 + 40).toISOString(),
            statusMessage: "You have already redeemed your Lunch QR pass.",
            canOpenQr: false,
          },
        ],
      }),
    } as Response);

    render(<MealQrAvailabilityCard messId="MESS-0001" isOfflineSnapshot={false} />);

    await waitFor(() => {
      expect(screen.getByText("USED")).toBeTruthy();
      expect(screen.getByText("You have already redeemed your Lunch QR pass.")).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("tab", { name: /Breakfast/i }));
    await waitFor(() => {
      expect(screen.getByText("EXPIRED")).toBeTruthy();
    });
    expect(screen.queryByRole("img")).toBeNull();
  });
});
