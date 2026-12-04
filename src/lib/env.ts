const TEST_SESSION_SECRET = "test-only-session-secret-0123456789abcdef0123456789abcdef01234567";
const TEST_PHONE_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

export function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (secret && secret.length >= 32) {
    return secret;
  }
  if (process.env.NODE_ENV === "test") {
    return TEST_SESSION_SECRET;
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

export function isDemoMode(): boolean {
  return process.env.NODE_ENV !== "production" && process.env.DEMO_MODE === "true";
}
