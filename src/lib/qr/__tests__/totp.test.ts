import { describe, expect, it } from "vitest";
import {
  generateRotatingQrToken,
  QR_POST_ROTATION_GRACE_MS,
  QR_STEP_MS,
  verifyRotatingQrToken,
} from "../totp";

describe("rotating 30s QR TOTP & anti-screenshot rejection", () => {
  const passCode = "a1b2c3d4e5f6a1b2c3d4e5f6";
  const secretHex = "0123456789abcdef0123456789abcdef0123456789abcdef";

  it("embeds no personal data and verifies within the active 30s window", async () => {
    const t0 = 1_796_360_010_000; // 10s into a 30s step
    const generated = await generateRotatingQrToken(passCode, secretHex, t0);
    expect(generated.token.startsWith(`v1.${passCode}.`)).toBe(true);
    expect(generated.token).not.toContain("MESS-");

    const ok = await verifyRotatingQrToken(generated.token, passCode, secretHex, t0 + 10_000);
    expect(ok.valid).toBe(true);
  });

  it("accepts previous step within 5s rotation grace, then rejects stale screenshots", async () => {
    const stepStart = Math.floor(1_796_360_000_000 / QR_STEP_MS) * QR_STEP_MS;
    const prevStepTime = stepStart - 5_000;
    const oldToken = await generateRotatingQrToken(passCode, secretHex, prevStepTime);

    // 2 seconds into new step -> accepted within 5s grace
    const withinGrace = await verifyRotatingQrToken(
      oldToken.token,
      passCode,
      secretHex,
      stepStart + 2_000
    );
    expect(withinGrace.valid).toBe(true);

    // 6 seconds into new step -> rejected as stale screenshot!
    const staleScreenshot = await verifyRotatingQrToken(
      oldToken.token,
      passCode,
      secretHex,
      stepStart + QR_POST_ROTATION_GRACE_MS + 1_000
    );
    expect(staleScreenshot.valid).toBe(false);
    expect(staleScreenshot.reason).toBe("EXPIRED_ROTATION");
  });

  it("rejects forged/tampered MAC signatures", async () => {
    const t0 = 1_796_360_010_000;
    const generated = await generateRotatingQrToken(passCode, secretHex, t0);
    const parts = generated.token.split(".");
    parts[3] = "ffffffffffffffff";
    const forged = parts.join(".");

    const res = await verifyRotatingQrToken(forged, passCode, secretHex, t0);
    expect(res.valid).toBe(false);
    expect(res.reason).toBe("BAD_MAC");
  });
});
