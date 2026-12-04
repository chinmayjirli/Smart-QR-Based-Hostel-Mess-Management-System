import fs from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { BadRequestError } from "@/lib/errors";
import { generateOpaqueToken, hmacSha256Hex, timingSafeEqualStr } from "@/lib/security/crypto";

export const MAX_PHOTO_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB
export const THUMB_TARGET_MAX_BYTES = 24 * 1024; // ~20 KB target
export const FULL_TARGET_MAX_BYTES = 175 * 1024; // ~150 KB target

const ALLOWED_IMAGE_FORMATS = new Set(["jpeg", "png", "webp"]);
const LOCAL_STORAGE_ROOT = path.resolve(process.cwd(), ".local-storage");

export interface ProcessedStudentPhotos {
  thumbnailBuffer: Buffer;
  fullBuffer: Buffer;
  thumbBytes: number;
  fullBytes: number;
  format: "webp";
}

async function encodeWithinBudget(
  source: Buffer,
  maxDimension: number,
  fit: "cover" | "inside",
  targetMaxBytes: number,
  initialQuality: number
): Promise<Buffer> {
  let quality = initialQuality;
  let result = await sharp(source)
    .rotate() // auto-orient based on EXIF, then strip metadata by omitting .withMetadata()
    .resize(maxDimension, maxDimension, {
      fit,
      withoutEnlargement: fit === "inside",
    })
    .webp({ quality })
    .toBuffer();

  while (result.byteLength > targetMaxBytes && quality > 30) {
    quality -= 12;
    result = await sharp(source)
      .rotate()
      .resize(maxDimension, maxDimension, {
        fit,
        withoutEnlargement: fit === "inside",
      })
      .webp({ quality })
      .toBuffer();
  }

  return result;
}

/**
 * Validates photo by decoded image content (never trusts filename or MIME header),
 * strips all EXIF/GPS/location metadata, and produces a ~20KB thumbnail + ~150KB full WebP.
 */
export async function processStudentPhoto(rawBuffer: Buffer): Promise<ProcessedStudentPhotos> {
  if (!rawBuffer || rawBuffer.byteLength === 0) {
    throw new BadRequestError("Student photo is required.", "PHOTO_REQUIRED");
  }
  if (rawBuffer.byteLength > MAX_PHOTO_UPLOAD_BYTES) {
    throw new BadRequestError("Photo exceeds the 5 MB upload limit.", "PHOTO_TOO_LARGE");
  }

  let metadata: sharp.Metadata;
  try {
    metadata = await sharp(rawBuffer).metadata();
  } catch {
    throw new BadRequestError(
      "Uploaded file is not a valid JPEG, PNG, or WebP image.",
      "INVALID_PHOTO_CONTENT"
    );
  }

  if (!metadata.format || !ALLOWED_IMAGE_FORMATS.has(metadata.format)) {
    throw new BadRequestError(
      "Only JPEG, PNG, and WebP photos are accepted.",
      "UNSUPPORTED_PHOTO_FORMAT"
    );
  }

  if (!metadata.width || !metadata.height || metadata.width < 64 || metadata.height < 64) {
    throw new BadRequestError("Photo resolution must be at least 64x64 pixels.", "PHOTO_TOO_SMALL");
  }

  const thumbnailBuffer = await encodeWithinBudget(
    rawBuffer,
    160,
    "cover",
    THUMB_TARGET_MAX_BYTES,
    72
  );
  const fullBuffer = await encodeWithinBudget(rawBuffer, 900, "inside", FULL_TARGET_MAX_BYTES, 80);

  return {
    thumbnailBuffer,
    fullBuffer,
    thumbBytes: thumbnailBuffer.byteLength,
    fullBytes: fullBuffer.byteLength,
    format: "webp",
  };
}

function getSupabaseStorageClient() {
  const url = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey || serviceKey.startsWith("replace-with-")) {
    return null;
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function storeStudentPhotos(
  processed: ProcessedStudentPhotos
): Promise<{ thumbPath: string; fullPath: string }> {
  const id = generateOpaqueToken(16);
  const thumbPath = `students/${id}/thumb.webp`;
  const fullPath = `students/${id}/full.webp`;

  const supabase = getSupabaseStorageClient();
  const bucket = process.env.SUPABASE_STORAGE_BUCKET ?? "student-photos";

  if (supabase) {
    const [thumbUpload, fullUpload] = await Promise.all([
      supabase.storage.from(bucket).upload(thumbPath, processed.thumbnailBuffer, {
        contentType: "image/webp",
        cacheControl: "31536000",
        upsert: false,
      }),
      supabase.storage.from(bucket).upload(fullPath, processed.fullBuffer, {
        contentType: "image/webp",
        cacheControl: "31536000",
        upsert: false,
      }),
    ]);

    if (thumbUpload.error || fullUpload.error) {
      throw new Error(
        `Photo storage upload failed: ${thumbUpload.error?.message ?? fullUpload.error?.message}`
      );
    }

    return { thumbPath, fullPath };
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error("Supabase Storage credentials must be configured in production.");
  }

  // Local dev/test fallback inside .local-storage (gitignored)
  const localDir = path.join(LOCAL_STORAGE_ROOT, "students", id);
  await fs.mkdir(localDir, { recursive: true });
  await Promise.all([
    fs.writeFile(path.join(localDir, "thumb.webp"), processed.thumbnailBuffer),
    fs.writeFile(path.join(localDir, "full.webp"), processed.fullBuffer),
  ]);

  return { thumbPath, fullPath };
}

export async function createSignedPhotoUrl(
  storagePath: string,
  expiresInSeconds = 300
): Promise<string> {
  const supabase = getSupabaseStorageClient();
  const bucket = process.env.SUPABASE_STORAGE_BUCKET ?? "student-photos";

  if (supabase) {
    const { data, error } = await supabase.storage
      .from(bucket)
      .createSignedUrl(storagePath, expiresInSeconds);
    if (error || !data?.signedUrl) {
      throw new Error(`Failed to create signed photo URL: ${error?.message ?? "Unknown error"}`);
    }
    return data.signedUrl;
  }

  const exp = Math.floor(Date.now() / 1000) + expiresInSeconds;
  const sig = hmacSha256Hex(`${storagePath}:${exp}`);
  const params = new URLSearchParams({
    path: storagePath,
    exp: String(exp),
    sig,
  });
  return `/api/files/photo?${params.toString()}`;
}

export function verifyLocalSignedPhotoParams(
  storagePath: string,
  expStr: string,
  sig: string
): boolean {
  if (!/^students\/[a-f0-9]{32}\/(thumb|full)\.webp$/.test(storagePath)) {
    return false;
  }
  const exp = Number(expStr);
  if (!Number.isSafeInteger(exp) || exp < Math.floor(Date.now() / 1000)) {
    return false;
  }
  const expectedSig = hmacSha256Hex(`${storagePath}:${exp}`);
  return timingSafeEqualStr(sig, expectedSig);
}

export async function readLocalPhotoBuffer(storagePath: string): Promise<Buffer> {
  const resolved = path.resolve(LOCAL_STORAGE_ROOT, storagePath);
  if (!resolved.startsWith(LOCAL_STORAGE_ROOT)) {
    throw new BadRequestError("Invalid photo path.");
  }
  return fs.readFile(resolved);
}
