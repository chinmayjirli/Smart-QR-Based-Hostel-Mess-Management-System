import { Role } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { requireAuthMock, getLatestDemoOtpsMock } = vi.hoisted(() => ({
  requireAuthMock: vi.fn(),
  getLatestDemoOtpsMock: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  requireAuth: requireAuthMock,
}));

vi.mock("@/services/otp.service", () => ({
  getLatestDemoOtps: getLatestDemoOtpsMock,
}));

import { ForbiddenError } from "@/lib/errors";
import { GET } from "@/app/api/admin/demo-otps/route";

describe("GET /api/admin/demo-otps gating", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...originalEnv };
    getLatestDemoOtpsMock.mockResolvedValue([
      {
        id: "otp-1",
        email: "live.student@example.com",
        purpose: "REGISTRATION",
        code: "123456",
        createdAt: "2026-12-06T12:00:00.000Z",
        expiresAt: "2026-12-06T12:05:00.000Z",
        consumed: false,
      },
    ]);
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("returns 404 when DEMO_MODE is false", async () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = "development";
    process.env.DEMO_MODE = "false";

    const res = await GET();
    expect(res.status).toBe(404);
    expect(requireAuthMock).not.toHaveBeenCalled();
    expect(getLatestDemoOtpsMock).not.toHaveBeenCalled();
  });

  it("returns 404 in production even when DEMO_MODE=true is set", async () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    process.env.DEMO_MODE = "true";

    const res = await GET();
    expect(res.status).toBe(404);
    expect(requireAuthMock).not.toHaveBeenCalled();
    expect(getLatestDemoOtpsMock).not.toHaveBeenCalled();
  });

  it("returns 403 for non-admin sessions even when DEMO_MODE=true", async () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = "test";
    process.env.DEMO_MODE = "true";
    requireAuthMock.mockRejectedValueOnce(new ForbiddenError("Admins only"));

    const res = await GET();
    expect(res.status).toBe(403);
    expect(getLatestDemoOtpsMock).not.toHaveBeenCalled();
  });

  it("returns up to 5 latest OTP entries for authenticated ADMIN in non-production DEMO_MODE", async () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = "test";
    process.env.DEMO_MODE = "true";
    requireAuthMock.mockResolvedValueOnce({ userId: "admin-1", role: Role.ADMIN });

    const res = await GET();
    expect(res.status).toBe(200);
    expect(requireAuthMock).toHaveBeenCalledWith(Role.ADMIN);
    expect(getLatestDemoOtpsMock).toHaveBeenCalledWith(5);

    const body = (await res.json()) as { otps: Array<{ code: string }> };
    expect(body.otps).toHaveLength(1);
    expect(body.otps[0]?.code).toBe("123456");
  });
});
