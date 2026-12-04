import { SubscriptionStatus } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { computePlanLifecycleState, selectEffectiveSubscription } from "../lifecycle.service";

describe("lifecycle.service transitions", () => {
  it("transitions ACTIVE -> GRACE -> EXPIRED strictly by IST date on read", () => {
    const sub = {
      startDate: "2026-12-01",
      endDate: "2026-12-30",
      graceDays: 5,
      status: SubscriptionStatus.ACTIVE,
    };

    // Active (including 5, 3, 1 days before and exact endDate)
    const activeDay = computePlanLifecycleState(sub, "2026-12-25");
    expect(activeDay.state).toBe("ACTIVE");
    expect(activeDay.daysUntilEnd).toBe(5);
    expect(activeDay.canCancel).toBe(true);
    expect(activeDay.canViewAndEat).toBe(true);

    const lastDay = computePlanLifecycleState(sub, "2026-12-30");
    expect(lastDay.state).toBe("ACTIVE");
    expect(lastDay.daysUntilEnd).toBe(0);
    expect(lastDay.canViewAndEat).toBe(true);

    // Grace period (Dec 31 .. Jan 4)
    const graceStart = computePlanLifecycleState(sub, "2026-12-31");
    expect(graceStart.state).toBe("GRACE");
    expect(graceStart.canCancel).toBe(true);
    expect(graceStart.canViewAndEat).toBe(true);

    const graceLastDay = computePlanLifecycleState(sub, "2027-01-04");
    expect(graceLastDay.state).toBe("GRACE");
    expect(graceLastDay.canViewAndEat).toBe(true);

    // Expired (Jan 5 onwards)
    const expired = computePlanLifecycleState(sub, "2027-01-05");
    expect(expired.state).toBe("EXPIRED");
    expect(expired.canCancel).toBe(false);
    expect(expired.canViewAndEat).toBe(false);
  });

  it("selects effective subscription covering early renewal dates", () => {
    const subs = [
      {
        startDate: "2026-12-01",
        endDate: "2026-12-30",
        graceDays: 5,
        status: SubscriptionStatus.ACTIVE,
      },
      {
        startDate: "2026-12-31",
        endDate: "2027-01-29",
        graceDays: 5,
        status: SubscriptionStatus.ACTIVE,
      },
    ];

    expect(selectEffectiveSubscription(subs, "2026-12-15")?.endDate).toBe("2026-12-30");
    expect(selectEffectiveSubscription(subs, "2027-01-10")?.endDate).toBe("2027-01-29");
  });
});
