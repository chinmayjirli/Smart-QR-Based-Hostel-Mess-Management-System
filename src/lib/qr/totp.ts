export const QR_STEP_MS = 30_000;
export const QR_POST_ROTATION_GRACE_MS = 5_000;
export const QR_PRE_ROTATION_SKEW_MS = 3_000;

export function getQrStep(timeMs: number): number {
  return Math.floor(timeMs / QR_STEP_MS);
}

/**
 * Browser- and Node-compatible HMAC-SHA256 truncated to 16 hex chars using Web Crypto.
 * Payload contains ONLY opaque pass code + 30s time step + MAC (never personal data).
 */
export async function computeRotatingQrSignature(
  passCode: string,
  secretHex: string,
  step: number
): Promise<string> {
  const enc = new TextEncoder();
  const key = await globalThis.crypto.subtle.importKey(
    "raw",
    enc.encode(secretHex),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuf = await globalThis.crypto.subtle.sign(
    "HMAC",
    key,
    enc.encode(`${passCode}:${step}`)
  );
  const bytes = new Uint8Array(sigBuf);
  let hex = "";
  for (let i = 0; i < 8; i++) {
    hex += (bytes[i] ?? 0).toString(16).padStart(2, "0");
  }
  return hex;
}

export async function generateRotatingQrToken(
  passCode: string,
  secretHex: string,
  serverNowMs: number
): Promise<{ token: string; step: number; secondsRemaining: number }> {
  const step = getQrStep(serverNowMs);
  const sig = await computeRotatingQrSignature(passCode, secretHex, step);
  const elapsedInStep = serverNowMs % QR_STEP_MS;
  const secondsRemaining = Math.max(1, Math.ceil((QR_STEP_MS - elapsedInStep) / 1000));
  return {
    token: `v1.${passCode}.${step}.${sig}`,
    step,
    secondsRemaining,
  };
}

export function parseRotatingQrToken(
  token: string
): { passCode: string; step: number; sig: string } | null {
  const parts = token.trim().split(".");
  if (parts.length !== 4 || parts[0] !== "v1") return null;
  const [, passCode, stepStr, sig] = parts;
  if (!passCode || !stepStr || !sig || !/^\d+$/.test(stepStr) || !/^[0-9a-f]{16}$/.test(sig)) {
    return null;
  }
  const step = Number(stepStr);
  if (!Number.isSafeInteger(step)) return null;
  return { passCode, step, sig };
}

export function constantTimeEqual(a: string, b: string): boolean {
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

export async function verifyRotatingQrToken(
  token: string,
  expectedPassCode: string,
  secretHex: string,
  nowMs: number
): Promise<{ valid: boolean; reason?: "BAD_FORMAT" | "EXPIRED_ROTATION" | "BAD_MAC" }> {
  const parsed = parseRotatingQrToken(token);
  if (!parsed || parsed.passCode !== expectedPassCode) {
    return { valid: false, reason: "BAD_FORMAT" };
  }

  const expectedSig = await computeRotatingQrSignature(expectedPassCode, secretHex, parsed.step);
  if (!constantTimeEqual(expectedSig, parsed.sig)) {
    return { valid: false, reason: "BAD_MAC" };
  }

  const currentStep = getQrStep(nowMs);
  const offsetInStep = nowMs % QR_STEP_MS;

  const allowedSteps = new Set<number>([currentStep]);
  if (offsetInStep < QR_POST_ROTATION_GRACE_MS) {
    allowedSteps.add(currentStep - 1);
  }
  if (offsetInStep >= QR_STEP_MS - QR_PRE_ROTATION_SKEW_MS) {
    allowedSteps.add(currentStep + 1);
  }

  if (!allowedSteps.has(parsed.step)) {
    return { valid: false, reason: "EXPIRED_ROTATION" };
  }

  return { valid: true };
}
