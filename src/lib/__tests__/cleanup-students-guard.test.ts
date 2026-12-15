import type { PrismaClient } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import {
  assertStudentCleanupAllowed,
  cleanupStudentData,
} from "../../../prisma/cleanup-students";

describe("prisma/cleanup-students production guard", () => {
  it("refuses to run when NODE_ENV, VERCEL_ENV, APP_ENV, or ENVIRONMENT is production", async () => {
    const mockPrisma = {
      $transaction: vi.fn(),
      user: { findMany: vi.fn() },
    } as unknown as PrismaClient;

    const prodVariants: Array<Record<string, string | undefined>> = [
      {
        NODE_ENV: "production",
        DEMO_MODE: "true",
        DEMO_DATABASE: "true",
        CONFIRM_STUDENT_CLEANUP: "YES",
      },
      {
        NODE_ENV: "development",
        VERCEL_ENV: "production",
        DEMO_MODE: "true",
        DEMO_DATABASE: "true",
        CONFIRM_STUDENT_CLEANUP: "YES",
      },
      {
        NODE_ENV: "test",
        APP_ENV: "production",
        DEMO_MODE: "true",
        DEMO_DATABASE: "true",
        CONFIRM_STUDENT_CLEANUP: "YES",
      },
      {
        NODE_ENV: "test",
        ENVIRONMENT: "production",
        DEMO_MODE: "true",
        DEMO_DATABASE: "true",
        CONFIRM_STUDENT_CLEANUP: "YES",
      },
    ];

    for (const env of prodVariants) {
      expect(() => assertStudentCleanupAllowed(env)).toThrow(/production/i);
      await expect(
        cleanupStudentData(mockPrisma, { confirm: true, env })
      ).rejects.toThrow(/production/i);
    }

    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it("requires DEMO_MODE=true, DEMO_DATABASE=true, and explicit confirmation in non-production", async () => {
    const mockPrisma = {
      $transaction: vi.fn(),
      user: { findMany: vi.fn() },
    } as unknown as PrismaClient;

    expect(() =>
      assertStudentCleanupAllowed({
        NODE_ENV: "development",
        DEMO_MODE: "false",
        DEMO_DATABASE: "true",
      })
    ).toThrow(/DEMO_MODE=true/);

    expect(() =>
      assertStudentCleanupAllowed({
        NODE_ENV: "development",
        DEMO_MODE: "true",
        DEMO_DATABASE: "false",
      })
    ).toThrow(/DEMO_DATABASE=true/);

    await expect(
      cleanupStudentData(mockPrisma, {
        confirm: false,
        env: { NODE_ENV: "test", DEMO_MODE: "true", DEMO_DATABASE: "true" },
      })
    ).rejects.toThrow(/explicit confirmation required/i);

    expect(() =>
      assertStudentCleanupAllowed({
        NODE_ENV: "development",
        VERCEL_ENV: "preview",
        DEMO_MODE: "true",
        DEMO_DATABASE: "true",
      })
    ).not.toThrow();

    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });
});
