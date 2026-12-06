import { describe, expect, it } from "vitest";
import {
  assertDemoSeedAllowed,
  isDemoMode,
  isDemoOtpHelperEnabled,
  isDemoSeedAllowed,
  validateStartupEnv,
} from "@/lib/env";

describe("startup environment validation", () => {
  const validProdEnv: NodeJS.ProcessEnv = {
    NODE_ENV: "production",
    VERCEL: "1",
    VERCEL_ENV: "production",
    DATABASE_URL:
      "postgresql://postgres.ref:pw@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?pgbouncer=true",
    DIRECT_URL: "postgresql://postgres.ref:pw@aws-0-ap-south-1.pooler.supabase.com:5432/postgres",
    SESSION_SECRET: "a".repeat(64),
    PHONE_ENCRYPTION_KEY: "0123456789abcdef".repeat(4),
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "service-role-secret-value",
    SUPABASE_STORAGE_BUCKET: "student-photos",
    EMAIL_DRIVER: "gmail",
    GMAIL_USER: "messportal@gmail.com",
    GMAIL_APP_PASSWORD: "abcd efgh ijkl mnop",
    EMAIL_FROM_NAME: "Hostel Mess Portal",
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: "0x4AAAAAAA",
    TURNSTILE_SECRET_KEY: "0x4BBBBBBB",
    CRON_SECRET: "c".repeat(64),
    DEMO_MODE: "false",
  };

  it("passes on complete production Vercel environment using pooler URL and Gmail SMTP", () => {
    expect(() => validateStartupEnv(validProdEnv)).not.toThrow();
  });

  it("fails with a clear list of missing/invalid variables in production without leaking secrets", () => {
    const secretVal = "not16chars";
    let caughtMessage = "";
    try {
      validateStartupEnv({
        NODE_ENV: "production",
        VERCEL: "1",
        VERCEL_ENV: "production",
        DATABASE_URL: "postgresql://postgres.ref:pw@host:5432/postgres",
        GMAIL_APP_PASSWORD: secretVal,
        DEMO_MODE: "true",
      });
    } catch (err) {
      caughtMessage = err instanceof Error ? err.message : "";
    }

    expect(caughtMessage).toMatch(
      /Startup environment configuration error:[\s\S]*DATABASE_URL.*pgbouncer[\s\S]*DIRECT_URL[\s\S]*SESSION_SECRET[\s\S]*PHONE_ENCRYPTION_KEY[\s\S]*DEMO_MODE[\s\S]*GMAIL_USER[\s\S]*GMAIL_APP_PASSWORD/
    );
    expect(caughtMessage).not.toContain(secretVal);
  });

  it("never enables DEMO_MODE when NODE_ENV is production", () => {
    const prevNode = process.env.NODE_ENV;
    const prevDemo = process.env.DEMO_MODE;
    try {
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";
      process.env.DEMO_MODE = "true";
      expect(isDemoMode()).toBe(false);
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevNode;
      process.env.DEMO_MODE = prevDemo;
    }
  });

  it("gates demo seed/reset behind DEMO_MODE=true AND DEMO_DATABASE=true and forbids production", () => {
    expect(
      isDemoSeedAllowed({ NODE_ENV: "development", DEMO_MODE: "true", DEMO_DATABASE: "true" })
    ).toBe(true);
    expect(
      isDemoSeedAllowed({ NODE_ENV: "development", DEMO_MODE: "true", DEMO_DATABASE: "false" })
    ).toBe(false);
    expect(
      isDemoSeedAllowed({ NODE_ENV: "development", DEMO_MODE: "false", DEMO_DATABASE: "true" })
    ).toBe(false);
    expect(
      isDemoSeedAllowed({ NODE_ENV: "production", DEMO_MODE: "true", DEMO_DATABASE: "true" })
    ).toBe(false);

    expect(() =>
      assertDemoSeedAllowed("demo:seed", {
        NODE_ENV: "development",
        DEMO_MODE: "true",
        DEMO_DATABASE: "false",
      })
    ).toThrow(/DEMO_DATABASE=true/);
    expect(() =>
      assertDemoSeedAllowed("demo:reset", {
        NODE_ENV: "production",
        DEMO_MODE: "true",
        DEMO_DATABASE: "true",
      })
    ).toThrow(/production/i);

    expect(isDemoOtpHelperEnabled({ NODE_ENV: "development", DEMO_MODE: "true" })).toBe(true);
    expect(isDemoOtpHelperEnabled({ NODE_ENV: "development", DEMO_MODE: "false" })).toBe(false);
    expect(isDemoOtpHelperEnabled({ NODE_ENV: "production", DEMO_MODE: "true" })).toBe(false);
  });
});
