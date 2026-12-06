import { resolveEmailDriver, validateGmailEnv } from "@/lib/email/config";

const TEST_SESSION_SECRET = "test-only-session-secret-0123456789abcdef0123456789abcdef01234567";
const TEST_PHONE_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

export function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (secret && secret.length >= 32) {
    return secret;
  }
  if (process.env.NODE_ENV !== "production") {
    return TEST_SESSION_SECRET;
  }
  throw new Error("SESSION_SECRET environment variable must be set (min 32 characters).");
}

export function getPhoneEncryptionKeyHex(): string {
  const key = process.env.PHONE_ENCRYPTION_KEY;
  if (key && /^[0-9a-fA-F]{64}$/.test(key)) {
    return key;
  }
  if (process.env.NODE_ENV !== "production") {
    return TEST_PHONE_KEY;
  }
  throw new Error("PHONE_ENCRYPTION_KEY must be a 64-character hex string (32 bytes).");
}

export function isDemoMode(env: Record<string, string | undefined> = process.env): boolean {
  return env.NODE_ENV !== "production" && env.DEMO_MODE === "true";
}

export function isDemoOtpHelperEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  return env.NODE_ENV !== "production" && isDemoMode(env);
}

export function isDemoSeedAllowed(env: Record<string, string | undefined> = process.env): boolean {
  return env.NODE_ENV !== "production" && env.DEMO_MODE === "true" && env.DEMO_DATABASE === "true";
}

export function assertDemoSeedAllowed(
  actionName: string,
  env: Record<string, string | undefined> = process.env
): void {
  if (env.NODE_ENV === "production") {
    throw new Error(`Refusing to run ${actionName}: NODE_ENV=production is strictly forbidden.`);
  }
  if (env.DEMO_MODE !== "true" || env.DEMO_DATABASE !== "true") {
    throw new Error(
      `Refusing to run ${actionName}: both DEMO_MODE=true and DEMO_DATABASE=true must be explicitly set.`
    );
  }
}

function isMissingOrPlaceholder(val: string | undefined): boolean {
  if (!val || !val.trim()) return true;
  return (
    val.includes("replace-with-") || val.includes("[PROJECT_REF]") || val.includes("[PASSWORD]")
  );
}

/**
 * Validates required environment variables on server startup and fails fast with
 * a clear, human-readable message naming every missing/invalid variable (without leaking values).
 */
export function validateStartupEnv(env: NodeJS.ProcessEnv = process.env): void {
  // Skip strict runtime validation during Next.js static build phase or unit tests.
  if (env.NEXT_PHASE === "phase-production-build" || env.NODE_ENV === "test") {
    return;
  }

  const errors: string[] = [];
  const isProd = env.NODE_ENV === "production";
  const isHostedProd = env.VERCEL === "1" || env.VERCEL_ENV === "production";

  if (isMissingOrPlaceholder(env.DATABASE_URL)) {
    errors.push("DATABASE_URL is missing (use Supabase Transaction Pooler port 6543 URL).");
  } else if (
    isHostedProd &&
    !env.DATABASE_URL!.includes("pgbouncer=true") &&
    !env.DATABASE_URL!.includes(":6543")
  ) {
    errors.push(
      "DATABASE_URL must use the pooled PgBouncer connection (port 6543 / ?pgbouncer=true) in production."
    );
  }

  if (isMissingOrPlaceholder(env.DIRECT_URL)) {
    errors.push("DIRECT_URL is missing (use direct PostgreSQL port 5432 URL for migrations).");
  }

  if (isProd) {
    if (isMissingOrPlaceholder(env.SESSION_SECRET) || (env.SESSION_SECRET?.length ?? 0) < 32) {
      errors.push("SESSION_SECRET must be set (minimum 32 characters) in production.");
    }
    if (!env.PHONE_ENCRYPTION_KEY || !/^[0-9a-fA-F]{64}$/.test(env.PHONE_ENCRYPTION_KEY)) {
      errors.push(
        "PHONE_ENCRYPTION_KEY must be a 64-character hex string (32 bytes) in production."
      );
    }
  }

  if (isHostedProd) {
    if (env.DEMO_MODE === "true") {
      errors.push("DEMO_MODE cannot be enabled in production; set DEMO_MODE=false.");
    }
    const requiredHostedVars = [
      "SUPABASE_URL",
      "SUPABASE_SERVICE_ROLE_KEY",
      "SUPABASE_STORAGE_BUCKET",
      "NEXT_PUBLIC_TURNSTILE_SITE_KEY",
      "TURNSTILE_SECRET_KEY",
      "CRON_SECRET",
    ] as const;

    for (const key of requiredHostedVars) {
      if (isMissingOrPlaceholder(env[key])) {
        errors.push(`${key} is missing or still set to a placeholder in production.`);
      }
    }
  }

  try {
    const driver = resolveEmailDriver(env);
    if (isHostedProd || isProd || driver === "gmail") {
      validateGmailEnv(env);
    }
  } catch (err) {
    errors.push(err instanceof Error ? err.message : "Gmail SMTP configuration is invalid.");
  }

  if (errors.length > 0) {
    throw new Error(
      `Startup environment configuration error:\n${errors.map((e) => ` - ${e}`).join("\n")}`
    );
  }
}
