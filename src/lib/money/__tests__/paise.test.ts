import { describe, expect, it } from "vitest";
import {
  assertValidPaise,
  computeCappedRefundAddition,
  computeSequentialCappedRefund,
  formatInr,
  paiseToRupeesString,
  rupeesToPaise,
} from "../paise";

describe("Integer paise money utilities", () => {
  it("parses decimal rupees without float precision drift", () => {
    expect(rupeesToPaise("19.99")).toBe(1999);
    expect(rupeesToPaise("150")).toBe(15000);
    expect(rupeesToPaise("12.5")).toBe(1250);
    expect(rupeesToPaise(35.1)).toBe(3510);
    expect(rupeesToPaise("0.00")).toBe(0);
  });

  it("rejects negative, malformed, or >2 decimal rupee inputs", () => {
    expect(() => rupeesToPaise("-10")).toThrow();
    expect(() => rupeesToPaise("12.345")).toThrow();
    expect(() => rupeesToPaise("abc")).toThrow();
    expect(() => assertValidPaise(12.5)).toThrow();
    expect(() => assertValidPaise(-1)).toThrow();
    expect(() => assertValidPaise(0, { allowZero: false })).toThrow();
  });

  it("formats INR cleanly in Indian numbering system", () => {
    expect(paiseToRupeesString(1999)).toBe("19.99");
    expect(formatInr(150000)).toBe("₹1,500.00");
    expect(formatInr(150000, { omitZeroDecimals: true })).toBe("₹1,500");
    expect(formatInr(12500000)).toBe("₹1,25,000.00");
  });

  it("caps refund additions at fee paid", () => {
    expect(computeCappedRefundAddition(290000, 5000, 300000)).toBe(5000);
    expect(computeCappedRefundAddition(298000, 5000, 300000)).toBe(2000);
    expect(computeCappedRefundAddition(300000, 5000, 300000)).toBe(0);
    expect(computeCappedRefundAddition(310000, 5000, 300000)).toBe(0);
  });

  it("computes sequential capped refund preview matching server per-slot credit math", () => {
    const partial = computeSequentialCappedRefund({
      currentBalancePaise: 7000,
      feePaidCapPaise: 10000,
      perSlotEstimatedRefundPaise: [4000, 4000, 4000],
    });
    expect(partial.perSlotCreditsPaise).toEqual([3000, 0, 0]);
    expect(partial.totalRefundPaise).toBe(3000);
    expect(partial.remainingCapPaise).toBe(0);

    const exactSplit = computeSequentialCappedRefund({
      currentBalancePaise: 4000,
      feePaidCapPaise: 10000,
      perSlotEstimatedRefundPaise: [4000, 4000],
    });
    expect(exactSplit.perSlotCreditsPaise).toEqual([4000, 2000]);
    expect(exactSplit.totalRefundPaise).toBe(6000);
    expect(exactSplit.remainingCapPaise).toBe(0);
  });
});
