import { TooManyRequestsError } from "@/lib/errors";
import { rateLimitRepository } from "@/repositories/rate-limit.repository";

export const MAX_PASSWORD_FAILURES = 5;
export const ACCOUNT_LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes
export const ADMIN_SCAN_RATE_LIMIT = 120;
export const ADMIN_SCAN_WINDOW_MS = 60 * 1000;
export const ADMIN_AI_RATE_LIMIT = 20;
export const ADMIN_AI_WINDOW_MS = 60 * 1000;

export async function enforceAdminAiRateLimit(
  adminId: string,
  now: Date = new Date(),
  repo: RateLimitRepoLike = rateLimitRepository
): Promise<void> {
  const key = `ai:admin:${adminId}`;
  const record = await repo.upsertWindowCount(key, ADMIN_AI_WINDOW_MS, now);
  if (record.count > ADMIN_AI_RATE_LIMIT) {
    const elapsedMs = now.getTime() - record.windowStart.getTime();
    const retryAfter = Math.max(1, Math.ceil((ADMIN_AI_WINDOW_MS - elapsedMs) / 1000));
    throw new TooManyRequestsError(
      "AI request limit reached (max 20 requests per minute). Please wait before generating again.",
      retryAfter
    );
  }
}

export async function enforceAdminScanRateLimit(
  adminId: string,
  now: Date = new Date(),
  repo: RateLimitRepoLike = rateLimitRepository
): Promise<void> {
  const key = `scan:admin:${adminId}`;
  const record = await repo.upsertWindowCount(key, ADMIN_SCAN_WINDOW_MS, now);
  if (record.count > ADMIN_SCAN_RATE_LIMIT) {
    const elapsedMs = now.getTime() - record.windowStart.getTime();
    const retryAfter = Math.max(1, Math.ceil((ADMIN_SCAN_WINDOW_MS - elapsedMs) / 1000));
    throw new TooManyRequestsError(
      "Scanner rate limit reached (max 120 scans per minute). Wait a few seconds before scanning again.",
      retryAfter
    );
  }
}

export interface RateLimitRepoLike {
  findByKey: typeof rateLimitRepository.findByKey;
  upsertWindowCount: typeof rateLimitRepository.upsertWindowCount;
  setLockout: typeof rateLimitRepository.setLockout;
  clearKey: typeof rateLimitRepository.clearKey;
}

export async function enforceIpRateLimit(
  ipAddress: string,
  scope: string,
  maxRequests: number,
  windowMs: number,
  now: Date = new Date(),
  repo: RateLimitRepoLike = rateLimitRepository
): Promise<void> {
  const key = `ip:${scope}:${ipAddress}`;
  const record = await repo.upsertWindowCount(key, windowMs, now);
  if (record.count > maxRequests) {
    const elapsedMs = now.getTime() - record.windowStart.getTime();
    const retryAfter = Math.max(1, Math.ceil((windowMs - elapsedMs) / 1000));
    throw new TooManyRequestsError(
      "Too many requests from this network. Please wait before trying again.",
      retryAfter
    );
  }
}

export async function assertAccountNotLocked(
  email: string,
  now: Date = new Date(),
  repo: RateLimitRepoLike = rateLimitRepository
): Promise<void> {
  const normalized = email.trim().toLowerCase();
  const key = `lock:login:${normalized}`;
  const record = await repo.findByKey(key);
  if (record?.lockedUntil && record.lockedUntil.getTime() > now.getTime()) {
    const retryAfter = Math.ceil((record.lockedUntil.getTime() - now.getTime()) / 1000);
    throw new TooManyRequestsError(
      "Account temporarily locked due to multiple failed login attempts. Try again in 15 minutes.",
      retryAfter,
      "ACCOUNT_LOCKED"
    );
  }
}

export async function recordPasswordFailure(
  email: string,
  now: Date = new Date(),
  repo: RateLimitRepoLike = rateLimitRepository
): Promise<{ locked: boolean; attempts: number }> {
  const normalized = email.trim().toLowerCase();
  const key = `lock:login:${normalized}`;
  const record = await repo.upsertWindowCount(key, ACCOUNT_LOCKOUT_MS, now);

  if (record.count >= MAX_PASSWORD_FAILURES) {
    const lockedUntil = new Date(now.getTime() + ACCOUNT_LOCKOUT_MS);
    await repo.setLockout(key, lockedUntil, record.count, record.windowStart);
    return { locked: true, attempts: record.count };
  }

  return { locked: false, attempts: record.count };
}

export async function clearPasswordFailures(
  email: string,
  repo: RateLimitRepoLike = rateLimitRepository
): Promise<void> {
  const normalized = email.trim().toLowerCase();
  await repo.clearKey(`lock:login:${normalized}`);
}

export function extractClientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "127.0.0.1";
}
