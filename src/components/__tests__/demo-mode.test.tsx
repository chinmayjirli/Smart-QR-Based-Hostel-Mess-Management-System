import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoOtpCard } from "@/components/admin/demo-otp-card";
import { DemoModeBanner } from "@/components/layout/demo-mode-banner";

describe("DEMO_MODE UI gating components", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("renders DemoOtpCard entries in non-production DEMO_MODE when API returns OTPs", async () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = "test";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          otps: [
            {
              id: "1",
              email: "guide.student@gmail.com",
              purpose: "REGISTRATION",
              code: "654321",
              createdAt: "2026-12-06T12:00:00.000Z",
              expiresAt: "2026-12-06T12:05:00.000Z",
              consumed: false,
            },
          ],
        }),
      }))
    );

    render(<DemoOtpCard />);
    expect(await screen.findByText("654321")).toBeTruthy();
    expect(screen.getByText("guide.student@gmail.com")).toBeTruthy();
  });

  it("removes DemoOtpCard when API returns 404 (DEMO_MODE disabled)", async () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = "test";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 404,
        json: async () => ({ error: { message: "Not found." } }),
      }))
    );

    render(<DemoOtpCard />);
    await waitFor(() => {
      expect(screen.queryByTestId("demo-otp-helper")).toBeNull();
    });
  });

  it("never renders DemoOtpCard or DemoModeBanner when NODE_ENV=production", () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    vi.stubGlobal("fetch", vi.fn());

    render(
      <>
        <DemoModeBanner active={true} />
        <DemoOtpCard />
      </>
    );

    expect(screen.queryByTestId("demo-mode-banner")).toBeNull();
    expect(screen.queryByTestId("demo-otp-helper")).toBeNull();
  });
});
