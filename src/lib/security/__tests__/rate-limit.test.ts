import { describe, expect, it } from "vitest";
import {
  ACCOUNT_LOCKOUT_MS,
  assertAccountNotLocked,
  clearPasswordFailures,
  enforceIpRateLimit,
  MAX_PASSWORD_FAILURES,
  type RateLimitRepoLike,
  recordPasswordFailure,
} from "../rate-limit";

function createInMemoryRateRepo(): RateLimitRepoLike {
  const store = new Map<
    string,
    { id: string; key: string; count: number; windowStart: Date; lockedUntil: Date | null }
  >();

  return {
    async findByKey(key) {
      return store.get(key) ?? null;
    },
    async upsertWindowCount(key, windowMs, now = new Date()) {
      const existing = store.get(key);
      if (!existing || now.getTime() - existing.windowStart.getTime() >= windowMs) {
        const created = { id: key, key, count: 1, windowStart: now, lockedUntil: null };
        store.set(key, created);
        return created;
      }
      existing.count += 1;
      return existing;
    },
    async setLockout(key, lockedUntil, count, windowStart) {
      const rec = { id: key, key, count, windowStart, lockedUntil, updatedAt: new Date() };
      store.set(key, rec);
      return rec;
    },
    async clearKey(key) {
      store.delete(key);
    },
  };
}

describe("DB-backed rate limiting & 15-min lockout", () => {
  it("locks account for 15 minutes after 5 failed password attempts", async () => {
    const repo = createInMemoryRateRepo();
    const t0 = new Date("2026-12-04T07:00:00.000Z");

    for (let i = 1; i < MAX_PASSWORD_FAILURES; i++) {
      const res = await recordPasswordFailure("student@example.edu", t0, repo);
      expect(res.locked).toBe(false);
    }

    const fifth = await recordPasswordFailure("student@example.edu", t0, repo);
    expect(fifth.locked).toBe(true);

    // Locked during the 15-minute window
    await expect(
      assertAccountNotLocked("student@example.edu", new Date(t0.getTime() + 60_000), repo)
    ).rejects.toThrow(/locked/i);

    // Unlocked after 15 minutes
    await expect(
      assertAccountNotLocked(
        "student@example.edu",
        new Date(t0.getTime() + ACCOUNT_LOCKOUT_MS + 1),
        repo
      )
    ).resolves.toBeUndefined();

    await clearPasswordFailures("student@example.edu", repo);
    await expect(assertAccountNotLocked("student@example.edu", t0, repo)).resolves.toBeUndefined();
  });

  it("enforces per-IP rate limits and resets after window", async () => {
    const repo = createInMemoryRateRepo();
    const t0 = new Date("2026-12-04T07:00:00.000Z");

    await enforceIpRateLimit("10.0.0.1", "login", 2, 60_000, t0, repo);
    await enforceIpRateLimit("10.0.0.1", "login", 2, 60_000, t0, repo);
    await expect(enforceIpRateLimit("10.0.0.1", "login", 2, 60_000, t0, repo)).rejects.toThrow(
      /Too many requests/i
    );

    // Different IP is unaffected
    await expect(
      enforceIpRateLimit("10.0.0.2", "login", 2, 60_000, t0, repo)
    ).resolves.toBeUndefined();

    // Window expired
    await expect(
      enforceIpRateLimit("10.0.0.1", "login", 2, 60_000, new Date(t0.getTime() + 61_000), repo)
    ).resolves.toBeUndefined();
  });
});
