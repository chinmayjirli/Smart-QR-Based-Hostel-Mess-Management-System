import { describe, expect, it, vi } from "vitest";
import { checkSystemHealth } from "../health.service";

describe("health.service", () => {
  it("returns ok=true when database ping succeeds", async () => {
    const res = await checkSystemHealth({
      pingDatabase: vi.fn().mockResolvedValue(true),
    });
    expect(res.ok).toBe(true);
    expect(res.database).toBe("connected");
    expect(res.istDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(res.istTime).toContain("IST");
  });

  it("returns ok=false when database ping fails", async () => {
    const res = await checkSystemHealth({
      pingDatabase: vi.fn().mockRejectedValue(new Error("connection refused")),
    });
    expect(res.ok).toBe(false);
    expect(res.database).toBe("unreachable");
  });
});
