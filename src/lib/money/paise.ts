/**
 * Integer paise money utilities.
 * All monetary amounts in the database and business logic are stored as integer paise
 * (1 INR = 100 paise). Floating-point arithmetic is never used.
 */

const RUPEE_INPUT_REGEX = /^\s*(\d+)(?:\.(\d{1,2}))?\s*$/;

/**
 * Validates that a number is a safe integer representing paise.
 */
export function assertValidPaise(
  paise: number,
  options: { allowZero?: boolean; allowNegative?: boolean } = {}
): number {
  const { allowZero = true, allowNegative = false } = options;
  if (!Number.isSafeInteger(paise)) {
    throw new Error(`Invalid paise amount: ${paise}. Must be a safe integer.`);
  }
  if (!allowNegative && paise < 0) {
    throw new Error(`Negative paise amount not allowed: ${paise}`);
  }
  if (!allowZero && paise === 0) {
    throw new Error("Zero paise amount not allowed.");
  }
  return paise;
}

/**
 * Parses a decimal rupee input (e.g. "19.99", "150", 25.5) into integer paise
 * without floating-point rounding bugs.
 */
export function rupeesToPaise(input: string | number): number {
  const raw = typeof input === "number" ? input.toFixed(2) : input;
  const match = RUPEE_INPUT_REGEX.exec(raw);
  if (!match) {
    throw new Error(`Invalid rupee amount: "${input}". Expected non-negative up to 2 decimals.`);
  }
  const whole = Number(match[1]);
  const fracPadded = (match[2] ?? "").padEnd(2, "0");
  const frac = Number(fracPadded);
  const paise = whole * 100 + frac;
  return assertValidPaise(paise);
}

/**
 * Converts integer paise to a plain decimal string (e.g. 1999 -> "19.99").
 */
export function paiseToRupeesString(paise: number): string {
  assertValidPaise(paise, { allowNegative: true });
  const sign = paise < 0 ? "-" : "";
  const abs = Math.abs(paise);
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, "0");
  return `${sign}${whole}.${frac}`;
}

/**
 * Formats integer paise in Indian Rupees (e.g. 150000 -> "₹1,500.00").
 */
export function formatInr(paise: number, options: { omitZeroDecimals?: boolean } = {}): string {
  assertValidPaise(paise, { allowNegative: true });
  const sign = paise < 0 ? "-" : "";
  const abs = Math.abs(paise);
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  const formattedWhole = new Intl.NumberFormat("en-IN").format(whole);
  if (options.omitZeroDecimals && frac === 0) {
    return `${sign}₹${formattedWhole}`;
  }
  return `${sign}₹${formattedWhole}.${String(frac).padStart(2, "0")}`;
}

/**
 * Caps a refund credit addition so total accumulated refund credit never exceeds fee paid.
 * Returns the actual credit amount that can be granted (integer paise >= 0).
 */
export function computeCappedRefundAddition(
  currentAccumulatedPaise: number,
  perMealRefundPaise: number,
  feePaidPaise: number
): number {
  assertValidPaise(currentAccumulatedPaise);
  assertValidPaise(perMealRefundPaise);
  assertValidPaise(feePaidPaise);
  if (currentAccumulatedPaise >= feePaidPaise) {
    return 0;
  }
  const remainingRoom = feePaidPaise - currentAccumulatedPaise;
  return Math.min(perMealRefundPaise, remainingRoom);
}

/**
 * Computes the exact capped total refund and per-meal credit breakdown for a batch
 * of candidate cancellations, matching cancellation.service.ts sequential cap math.
 */
export function computeSequentialCappedRefund(input: {
  currentBalancePaise: number;
  feePaidCapPaise: number;
  perSlotEstimatedRefundPaise: number[];
}): {
  totalRefundPaise: number;
  perSlotCreditsPaise: number[];
  remainingCapPaise: number;
} {
  assertValidPaise(input.currentBalancePaise);
  assertValidPaise(input.feePaidCapPaise);

  let running = Math.min(input.currentBalancePaise, input.feePaidCapPaise);
  const perSlotCreditsPaise: number[] = [];
  let totalRefundPaise = 0;

  for (const rawEstimate of input.perSlotEstimatedRefundPaise) {
    const estimate = assertValidPaise(rawEstimate);
    const credit = computeCappedRefundAddition(running, estimate, input.feePaidCapPaise);
    perSlotCreditsPaise.push(credit);
    running += credit;
    totalRefundPaise += credit;
  }

  return {
    totalRefundPaise,
    perSlotCreditsPaise,
    remainingCapPaise: Math.max(0, input.feePaidCapPaise - running),
  };
}
