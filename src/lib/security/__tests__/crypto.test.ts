import { describe, expect, it } from "vitest";
import {
  decryptPhone,
  encryptPhone,
  generateNumericOtp,
  hashPassword,
  hmacSha256Hex,
  timingSafeEqualStr,
  verifyPassword,
} from "../crypto";

describe("security crypto utilities", () => {
  it("encrypts and decrypts student phone numbers with AES-256-GCM", () => {
    const encrypted1 = encryptPhone("+919876543210");
    const encrypted2 = encryptPhone("+919876543210");

    expect(encrypted1).not.toContain("9876543210");
    expect(encrypted1).not.toBe(encrypted2); // unique random IV every time
    expect(decryptPhone(encrypted1)).toBe("+919876543210");
    expect(decryptPhone(encrypted2)).toBe("+919876543210");
  });

  it("rejects tampered encrypted phone payload", () => {
    const encrypted = encryptPhone("9876543210");
    const parts = encrypted.split(":");
    parts[3] = "00".repeat(parts[3]!.length / 2);
    expect(() => decryptPhone(parts.join(":"))).toThrow();
  });

  it("hashes and verifies passwords with bcrypt", async () => {
    const hash = await hashPassword("SuperSecret123!");
    expect(hash).not.toContain("SuperSecret123!");
    expect(await verifyPassword("SuperSecret123!", hash)).toBe(true);
    expect(await verifyPassword("WrongPassword", hash)).toBe(false);
  });

  it("generates 6-digit OTPs and verifies HMAC signatures timing-safely", () => {
    for (let i = 0; i < 20; i++) {
      expect(generateNumericOtp()).toMatch(/^\d{6}$/);
    }
    const sig = hmacSha256Hex("payload");
    expect(timingSafeEqualStr(sig, hmacSha256Hex("payload"))).toBe(true);
    expect(timingSafeEqualStr(sig, hmacSha256Hex("other"))).toBe(false);
  });
});
