import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DemoScannerHelpers } from "@/components/scanner/demo-scanner-helpers";
import { TooManyRequestsError } from "@/lib/errors";
import { generateRotatingQrToken, verifyRotatingQrToken } from "@/lib/qr/totp";
import {
  DUPLICATE_SCAN_WINDOW_MS,
  getCameraErrorDetails,
  getCameraStatusBadge,
  isFatalCameraError,
  normalizeScannedToken,
  shouldIgnoreDuplicateScan,
} from "@/lib/scanner/camera-errors";
import {
  ADMIN_SCAN_RATE_LIMIT,
  ADMIN_SCAN_WINDOW_MS,
  enforceAdminScanRateLimit,
  type RateLimitRepoLike,
} from "@/lib/security/rate-limit";
import {
  DEFAULT_PERMISSIONS_POLICY,
  SCANNER_PERMISSIONS_POLICY,
  SCANNER_ROUTE,
  buildCspHeader,
  buildSecurityHeadersConfig,
} from "@/lib/security/headers";
import { scanQrSchema } from "@/lib/validation/phase2";

describe("scanner validation & normalization", () => {
  it("trims whitespace and enforces max 2048 chars and v1 prefix", () => {
    const valid = scanQrSchema.parse({ token: "   v1.abc123.123456.0123456789abcdef   " });
    expect(valid.token).toBe("v1.abc123.123456.0123456789abcdef");

    const maxValid = `v1.${"a".repeat(2020)}.123456.0123456789abcdef`;
    expect(maxValid.length).toBeLessThanOrEqual(2048);
    expect(scanQrSchema.parse({ token: maxValid }).token).toBe(maxValid);

    const tooLong = `v1.${"a".repeat(2050)}.123456.0123456789abcdef`;
    expect(() => scanQrSchema.parse({ token: tooLong })).toThrow();

    expect(() => scanQrSchema.parse({ token: "https://example.com/qr" })).toThrow();
    expect(() => scanQrSchema.parse({ token: "" })).toThrow();
  });

  it("normalizes scanned tokens consistently", () => {
    expect(normalizeScannedToken("  v1.pass.100.0123456789abcdef \n ")).toBe(
      "v1.pass.100.0123456789abcdef"
    );
  });
});

describe("QR rotation verification & oracle resistance", () => {
  it("returns BAD_MAC instead of EXPIRED_ROTATION when MAC is invalid even on stale step", async () => {
    const passCode = "PASS_UNIT_01";
    const secretHex = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";
    const nowMs = 1_796_625_000_000;
    const forgedStale = `v1.${passCode}.1.deadbeefdeadbeef`;
    const res = await verifyRotatingQrToken(forgedStale, passCode, secretHex, nowMs);
    expect(res).toEqual({ valid: false, reason: "BAD_MAC" });
  });

  it("returns EXPIRED_ROTATION when HMAC is authentic but step is outside grace window", async () => {
    const passCode = "PASS_UNIT_02";
    const secretHex = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";
    const stepMs = 1_796_625_000_000;
    const gen = await generateRotatingQrToken(passCode, secretHex, stepMs);
    const laterMs = stepMs + 60_000;
    const res = await verifyRotatingQrToken(gen.token, passCode, secretHex, laterMs);
    expect(res).toEqual({ valid: false, reason: "EXPIRED_ROTATION" });
  });
});

describe("duplicate scan debounce", () => {
  it("ignores the same normalized token within 3 seconds and allows after 3 seconds or for new tokens", () => {
    const t0 = 10_000;
    expect(
      shouldIgnoreDuplicateScan(
        "v1.a.1.0000000000000000",
        t0,
        " v1.a.1.0000000000000000 ",
        t0 + 1500
      )
    ).toBe(true);
    expect(
      shouldIgnoreDuplicateScan(
        "v1.a.1.0000000000000000",
        t0,
        "v1.a.1.0000000000000000",
        t0 + DUPLICATE_SCAN_WINDOW_MS
      )
    ).toBe(false);
    expect(
      shouldIgnoreDuplicateScan("v1.a.1.0000000000000000", t0, "v1.b.1.0000000000000000", t0 + 200)
    ).toBe(false);
  });
});

describe("camera error mapping & status badges", () => {
  it("maps permission denied with Chrome, Edge, Brave, and Windows instructions", () => {
    const err = getCameraErrorDetails({ kind: "permission-denied", name: "NotAllowedError" });
    expect(err.kind).toBe("permission-denied");
    expect(err.status).toBe("blocked");
    const joined = err.instructions.join(" ");
    expect(joined).toMatch(/Chrome/i);
    expect(joined).toMatch(/Edge/i);
    expect(joined).toMatch(/Brave/i);
    expect(joined).toMatch(/Windows/i);
  });

  it("maps no-camera, in-use, overconstrained, insecure-context, and unsupported cleanly", () => {
    expect(getCameraErrorDetails({ name: "NotFoundError" }).status).toBe("no-camera");
    expect(getCameraErrorDetails({ name: "NotReadableError" }).kind).toBe("in-use");
    expect(getCameraErrorDetails({ name: "OverconstrainedError" }).kind).toBe("overconstrained");
    expect(getCameraErrorDetails({ name: "ConstraintNotSatisfiedError" }).kind).toBe(
      "overconstrained"
    );
    expect(getCameraErrorDetails({ kind: "insecure-context" }).kind).toBe("insecure-context");
    expect(getCameraErrorDetails({ kind: "unsupported" }).kind).toBe("unsupported");
  });

  it("distinguishes fatal hardware/permission camera errors from transient decode glitches", () => {
    expect(isFatalCameraError({ name: "NotAllowedError" })).toBe(true);
    expect(isFatalCameraError({ name: "NotFoundError" })).toBe(true);
    expect(isFatalCameraError({ name: "NotReadableError" })).toBe(true);
    expect(isFatalCameraError({ kind: "permission-denied" })).toBe(true);
    expect(isFatalCameraError(new Error("Corrupt frame buffer"))).toBe(false);
  });

  it("exposes truthful camera status badge metadata", () => {
    expect(getCameraStatusBadge("idle").label).toBe("Idle");
    expect(getCameraStatusBadge("starting").label).toBe("Starting camera");
    expect(getCameraStatusBadge("scanning").label).toBe("Scanning");
    expect(getCameraStatusBadge("paused").label).toBe("Paused");
    expect(getCameraStatusBadge("blocked").label).toBe("Camera blocked");
    expect(getCameraStatusBadge("no-camera").label).toBe("No camera");
  });
});

describe("security headers & CSP", () => {
  it("allows camera=(self) ONLY on /admin/scanner and keeps camera=() globally", () => {
    const rules = buildSecurityHeadersConfig(true);
    expect(rules).toHaveLength(2);

    const globalRule = rules[0]!;
    expect(globalRule.source).toBe("/(.*)");
    expect(globalRule.headers.find((h) => h.key === "Permissions-Policy")?.value).toBe(
      DEFAULT_PERMISSIONS_POLICY
    );
    expect(DEFAULT_PERMISSIONS_POLICY).toContain("camera=()");

    const scannerRule = rules[1]!;
    expect(scannerRule.source).toBe(SCANNER_ROUTE);
    expect(scannerRule.headers.find((h) => h.key === "Permissions-Policy")?.value).toBe(
      SCANNER_PERMISSIONS_POLICY
    );
    expect(SCANNER_PERMISSIONS_POLICY).toContain("camera=(self)");
  });

  it("permits WebAssembly & blob workers without external CDN hosts or unsafe-eval in production", () => {
    const prodCsp = buildCspHeader(true);
    expect(prodCsp).toContain("'wasm-unsafe-eval'");
    expect(prodCsp).not.toContain("'unsafe-eval'");
    expect(prodCsp).toContain("worker-src 'self' blob:");
    expect(prodCsp).toContain("child-src 'self' blob:");
    expect(prodCsp).toContain("connect-src 'self' blob:");
    expect(prodCsp).not.toMatch(/jsdelivr|unpkg|cdnjs/i);

    const devCsp = buildCspHeader(false);
    expect(devCsp).toContain("'wasm-unsafe-eval'");
    expect(devCsp).toContain("'unsafe-eval'");
  });
});

describe("admin scan rate limiting", () => {
  it("allows up to 120 scans per minute per admin and blocks the 121st", async () => {
    let count = 0;
    const windowStart = new Date("2026-12-07T07:00:00Z");
    const mockRepo: RateLimitRepoLike = {
      findByKey: vi.fn(async () => null),
      upsertWindowCount: vi.fn(async () => {
        count += 1;
        return {
          id: "rl-1",
          key: "scan:admin:adm-1",
          count,
          windowStart,
          lockedUntil: null,
          updatedAt: windowStart,
        };
      }),
      setLockout: vi.fn(async () => ({
        id: "rl-1",
        key: "scan:admin:adm-1",
        count,
        windowStart,
        lockedUntil: null,
        updatedAt: windowStart,
      })),
      clearKey: vi.fn(async () => {}),
    };

    const now = new Date(windowStart.getTime() + 10_000);
    for (let i = 0; i < ADMIN_SCAN_RATE_LIMIT; i++) {
      await enforceAdminScanRateLimit("adm-1", now, mockRepo);
    }
    expect(ADMIN_SCAN_RATE_LIMIT).toBe(120);
    expect(ADMIN_SCAN_WINDOW_MS).toBe(60_000);
    await expect(enforceAdminScanRateLimit("adm-1", now, mockRepo)).rejects.toThrow(
      TooManyRequestsError
    );
  });
});

describe("DemoScannerHelpers gating", () => {
  it("renders nothing when disabled or in production", () => {
    const { container, rerender } = render(
      React.createElement(DemoScannerHelpers, {
        enabled: false,
        demoMealOverride: "REAL_TIME",
        onDemoMealOverrideChange: vi.fn(),
        onTokenDecodedFromImage: vi.fn(async () => {}),
        onAfterReset: vi.fn(async () => {}),
      })
    );
    expect(container.innerHTML).toBe("");

    vi.stubEnv("NODE_ENV", "production");
    rerender(
      React.createElement(DemoScannerHelpers, {
        enabled: true,
        demoMealOverride: "REAL_TIME",
        onDemoMealOverrideChange: vi.fn(),
        onTokenDecodedFromImage: vi.fn(async () => {}),
        onAfterReset: vi.fn(async () => {}),
      })
    );
    expect(container.innerHTML).toBe("");
    vi.unstubAllEnvs();
  });

  it("renders Demo Time selector, Reset today's scans, and Scan from image in non-prod DEMO_MODE", () => {
    render(
      React.createElement(DemoScannerHelpers, {
        enabled: true,
        demoMealOverride: "REAL_TIME",
        onDemoMealOverrideChange: vi.fn(),
        onTokenDecodedFromImage: vi.fn(async () => {}),
        onAfterReset: vi.fn(async () => {}),
      })
    );
    expect(screen.getByLabelText(/Demo gate time override/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Reset today's scans/i })).toBeTruthy();
    expect(screen.getByLabelText(/Scan QR from uploaded image/i)).toBeTruthy();
  });
});
