import sharp from "sharp";
import { describe, expect, it } from "vitest";
import {
  FULL_TARGET_MAX_BYTES,
  MAX_PHOTO_UPLOAD_BYTES,
  processStudentPhoto,
  THUMB_TARGET_MAX_BYTES,
  verifyLocalSignedPhotoParams,
} from "../photo";
import { hmacSha256Hex } from "@/lib/security/crypto";

describe("student photo processing & validation", () => {
  it("re-encodes JPEG to WebP, strips EXIF/GPS metadata, and respects size targets", async () => {
    const jpegWithExif = await sharp({
      create: {
        width: 400,
        height: 400,
        channels: 3,
        background: { r: 40, g: 130, b: 95 },
      },
    })
      .withMetadata({
        exif: {
          IFD0: {
            Make: "TestCamera",
            Model: "GPSPhone",
          },
        },
      })
      .jpeg({ quality: 90 })
      .toBuffer();

    const processed = await processStudentPhoto(jpegWithExif);
    expect(processed.format).toBe("webp");
    expect(processed.thumbBytes).toBeLessThanOrEqual(THUMB_TARGET_MAX_BYTES);
    expect(processed.fullBytes).toBeLessThanOrEqual(FULL_TARGET_MAX_BYTES);

    const thumbMeta = await sharp(processed.thumbnailBuffer).metadata();
    const fullMeta = await sharp(processed.fullBuffer).metadata();
    expect(thumbMeta.format).toBe("webp");
    expect(thumbMeta.exif).toBeUndefined();
    expect(fullMeta.exif).toBeUndefined();
  });

  it("rejects disguised non-image payloads (XSS/SVG/HTML)", async () => {
    const fakeJpg = Buffer.from('<svg onload="alert(1)"></svg>', "utf8");
    await expect(processStudentPhoto(fakeJpg)).rejects.toThrow(/valid|accepted|format/i);

    const textPayload = Buffer.from("MZ-fake-executable", "utf8");
    await expect(processStudentPhoto(textPayload)).rejects.toThrow();
  });

  it("rejects empty, oversized, and tiny photos", async () => {
    await expect(processStudentPhoto(Buffer.alloc(0))).rejects.toThrow(/required/i);
    await expect(processStudentPhoto(Buffer.alloc(MAX_PHOTO_UPLOAD_BYTES + 1))).rejects.toThrow(
      /5 MB/i
    );

    const tinyPng = await sharp({
      create: { width: 32, height: 32, channels: 3, background: { r: 0, g: 0, b: 0 } },
    })
      .png()
      .toBuffer();
    await expect(processStudentPhoto(tinyPng)).rejects.toThrow(/64x64/i);
  });

  it("validates local signed photo URL parameters and rejects path traversal or expiry", () => {
    const validPath = "students/0123456789abcdef0123456789abcdef/thumb.webp";
    const futureExp = String(Math.floor(Date.now() / 1000) + 120);
    const sig = hmacSha256Hex(`${validPath}:${futureExp}`);

    expect(verifyLocalSignedPhotoParams(validPath, futureExp, sig)).toBe(true);
    expect(verifyLocalSignedPhotoParams("../etc/passwd", futureExp, sig)).toBe(false);

    const pastExp = String(Math.floor(Date.now() / 1000) - 10);
    const pastSig = hmacSha256Hex(`${validPath}:${pastExp}`);
    expect(verifyLocalSignedPhotoParams(validPath, pastExp, pastSig)).toBe(false);
  });
});
