import React from "react";
import { MealType } from "@prisma/client";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AdminScannerPage from "@/app/admin/scanner/page";
import { GateQrScanner } from "@/components/scanner/gate-qr-scanner";
import { SCANNER_DEVICE_STORAGE_KEY } from "@/lib/scanner/camera-errors";

vi.mock("next/navigation", () => ({
  usePathname: () => "/admin/scanner",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

vi.mock("@/components/layout/admin-shell", () => ({
  AdminShell: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="admin-shell">{children}</div>
  ),
}));

vi.mock("@/components/realtime/realtime-provider", () => ({
  RealtimeBridge: () => null,
}));

const mockYudielError = vi.fn();

vi.mock("@/components/scanner/yudiel-scanner-view", () => ({
  YudielScannerView: ({
    activeDeviceId,
    onDecoded,
    onError,
    onDevicesChange,
    onCameraReady,
  }: {
    activeDeviceId: string;
    onDecoded: (t: string) => void;
    onError: (e: unknown) => void;
    onDevicesChange: (d: Array<{ deviceId: string; label: string }>) => void;
    onCameraReady: (label: string) => void;
  }) => {
    React.useEffect(() => {
      onDevicesChange([
        { deviceId: "cam-front", label: "Front Webcam" },
        { deviceId: "cam-rear", label: "Rear Camera" },
      ]);
      onCameraReady(activeDeviceId === "cam-rear" ? "Rear Camera" : "Front Webcam");
    }, [activeDeviceId, onDevicesChange, onCameraReady]);

    React.useEffect(() => {
      mockYudielError.mockImplementation((err: unknown) => onError(err));
    }, [onError]);

    return (
      <div data-testid="mock-yudiel-view" data-device-id={activeDeviceId}>
        <button
          type="button"
          onClick={() => onDecoded("v1.TESTPASS.1000.0123456789abcdef")}
        >
          Trigger Mock Scan
        </button>
        <button
          type="button"
          onClick={() => onError({ name: "NotAllowedError", message: "Permission denied" })}
        >
          Trigger Denied Error
        </button>
        <button
          type="button"
          onClick={() => onError({ name: "NotFoundError", message: "Requested device not found" })}
        >
          Trigger No Camera Error
        </button>
      </div>
    );
  },
}));

describe("Admin QR Scanner UI — Verdicts, History, Camera Controls & Duplicate Guard", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        getUserMedia: vi.fn(),
        enumerateDevices: vi.fn(async () => [
          { kind: "videoinput", deviceId: "cam-front", label: "Front Webcam" },
          { kind: "videoinput", deviceId: "cam-rear", label: "Rear Camera" },
        ]),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
      configurable: true,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("displays VALID, ALREADY USED, and INVALID clearly, excludes invalid scans from history, and prevents rapid duplicate detections", async () => {
    const successfulRows: Array<{
      id: string;
      verdictCode: string;
      studentName: string | null;
      messId: string | null;
      mealDate: string | null;
      mealType: MealType | null;
      serveMethod: string | null;
      gateName: string;
      scannedAtIst: string;
      createdAtIso: string;
    }> = [];

    let scanCallCount = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();

        if (url.includes("/api/admin/scanner/summary")) {
          return new Response(
            JSON.stringify({
              gateName: "Dining Gate A",
              autoRotateSec: 30,
              isDemoMode: false,
              todayIst: "2026-12-16",
              verifiedCount: successfulRows.length,
              rejectedCount: scanCallCount - successfulRows.length,
              passRate: null,
              recentScans: successfulRows,
              successfulScans: successfulRows,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }

        if (url.includes("/api/admin/scan")) {
          scanCallCount += 1;
          const body = JSON.parse(String(init?.body ?? "{}")) as { token?: string };
          if (body.token === "v1.VALID.100.0123456789abcdef") {
            successfulRows.unshift({
              id: `ev-${scanCallCount}`,
              verdictCode: "VALID",
              studentName: "Aarav Patil",
              messId: "MESS-0001",
              mealDate: "2026-12-16",
              mealType: MealType.LUNCH,
              serveMethod: "SCAN",
              gateName: "Dining Gate A",
              scannedAtIst: "16 Dec 2026, 1:05 pm IST",
              createdAtIso: "2026-12-16T07:35:00.000Z",
            });
            return new Response(
              JSON.stringify({
                verdict: "VALID",
                message: "Valid, serve meal.",
                mealDate: "2026-12-16",
                mealType: MealType.LUNCH,
                servedAtIst: "16 Dec 2026, 1:05 pm IST",
                student: {
                  name: "Aarav Patil",
                  messId: "MESS-0001",
                  roomNumber: "A-101",
                  photoThumbUrl: "/icons/icon-192.png",
                },
              }),
              { status: 200, headers: { "Content-Type": "application/json" } }
            );
          }

          if (body.token === "v1.USED.100.0123456789abcdef") {
            return new Response(
              JSON.stringify({
                verdict: "ALREADY_SERVED",
                message: "Already served via QR scan at 16 Dec 2026, 1:05 pm IST.",
                mealDate: "2026-12-16",
                mealType: MealType.LUNCH,
                student: {
                  name: "Aarav Patil",
                  messId: "MESS-0001",
                  roomNumber: "A-101",
                  photoThumbUrl: "/icons/icon-192.png",
                },
              }),
              { status: 200, headers: { "Content-Type": "application/json" } }
            );
          }

          return new Response(
            JSON.stringify({
              verdict: "EXPIRED_CODE",
              message: "Expired QR code (possible screenshot).",
              mealDate: "2026-12-16",
              mealType: MealType.LUNCH,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }

        return new Response(JSON.stringify({ error: { message: "Unexpected" } }), { status: 404 });
      })
    );

    render(<AdminScannerPage />);

    // 1. Valid QR token -> VALID + student details + appears in Recent Successful Scans
    const tokenInput = screen.getByLabelText("Paste QR token");
    fireEvent.change(tokenInput, { target: { value: "v1.VALID.100.0123456789abcdef" } });
    fireEvent.click(screen.getByRole("button", { name: /Verify Token/i }));

    await waitFor(() => {
      expect(screen.getByTestId("scan-verdict-heading")).toHaveTextContent("VALID");
    });
    const historySection = screen.getByTestId("successful-scans-list");
    expect(within(historySection).getByText("Aarav Patil")).toBeTruthy();
    expect(within(historySection).getByText("MESS-0001")).toBeTruthy();

    // 2. Expired/Invalid QR token -> INVALID + reason shown + NOT added to history
    fireEvent.change(tokenInput, { target: { value: "v1.EXPIRED.100.0123456789abcdef" } });
    fireEvent.click(screen.getByRole("button", { name: /Verify Token/i }));

    await waitFor(() => {
      expect(screen.getByTestId("scan-verdict-heading")).toHaveTextContent("INVALID");
      expect(screen.getByText(/Expired QR code/i)).toBeTruthy();
    });
    expect(within(historySection).queryByText("EXPIRED_CODE")).toBeNull();

    // 3. Already used QR token -> ALREADY USED + NOT duplicated in history
    fireEvent.change(tokenInput, { target: { value: "v1.USED.100.0123456789abcdef" } });
    fireEvent.click(screen.getByRole("button", { name: /Verify Token/i }));

    await waitFor(() => {
      expect(screen.getByTestId("scan-verdict-heading")).toHaveTextContent("ALREADY USED");
      expect(screen.getByText("ALREADY_SERVED")).toBeTruthy();
    });
    expect(within(historySection).getAllByText("Aarav Patil")).toHaveLength(1);
    expect(within(historySection).queryByText("ALREADY_SERVED")).toBeNull();
  });

  it("handles camera permission denied, camera unavailable, camera switching, and stops duplicate scans", async () => {
    const onTokenDecoded = vi.fn();
    const onCameraError = vi.fn();
    const onStartRequested = vi.fn();
    const onStopRequested = vi.fn();

    render(
      <GateQrScanner
        active={true}
        paused={false}
        gateName="Dining Gate A"
        status="scanning"
        error={null}
        onStartRequested={onStartRequested}
        onStopRequested={onStopRequested}
        onResumeRequested={vi.fn()}
        onCameraReady={vi.fn()}
        onCameraError={onCameraError}
        onTokenDecoded={onTokenDecoded}
      />
    );

    // Switch camera persists selected deviceId
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Switch Camera/i })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole("button", { name: /Switch Camera/i }));
    expect(window.localStorage.getItem(SCANNER_DEVICE_STORAGE_KEY)).toBe("cam-front");
    fireEvent.click(screen.getByRole("button", { name: /Switch Camera/i }));
    expect(window.localStorage.getItem(SCANNER_DEVICE_STORAGE_KEY)).toBe("cam-rear");

    // Repeated detections of the same QR within 3 seconds trigger only once
    const mockScanBtn = screen.getByRole("button", { name: /Trigger Mock Scan/i });
    fireEvent.click(mockScanBtn);
    fireEvent.click(mockScanBtn);
    expect(onTokenDecoded).toHaveBeenCalledTimes(1);

    // Permission denied & Camera unavailable trigger mapped friendly errors
    fireEvent.click(screen.getByRole("button", { name: /Trigger Denied Error/i }));
    expect(onCameraError).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: "permission-denied", status: "blocked" })
    );

    fireEvent.click(screen.getByRole("button", { name: /Trigger No Camera Error/i }));
    expect(onCameraError).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: "no-camera", status: "no-camera" })
    );
  });
});
