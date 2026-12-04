import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { ForbiddenError, handleApiError, NotFoundError } from "@/lib/errors";
import { readLocalPhotoBuffer, verifyLocalSignedPhotoParams } from "@/lib/storage/photo";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const { user } = await requireAuth();
    const storagePath = req.nextUrl.searchParams.get("path") ?? "";
    const exp = req.nextUrl.searchParams.get("exp") ?? "";
    const sig = req.nextUrl.searchParams.get("sig") ?? "";

    if (!verifyLocalSignedPhotoParams(storagePath, exp, sig)) {
      throw new ForbiddenError("Signed photo link is invalid or expired.");
    }

    if (user.role !== Role.ADMIN) {
      const ownThumb = user.studentProfile?.photoThumbPath;
      const ownFull = user.studentProfile?.photoFullPath;
      if (storagePath !== ownThumb && storagePath !== ownFull) {
        throw new ForbiddenError("You can only access your own photo.");
      }
    }

    let buffer: Buffer;
    try {
      buffer = await readLocalPhotoBuffer(storagePath);
    } catch {
      throw new NotFoundError("Photo not found.");
    }

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": "image/webp",
        "Cache-Control": "private, max-age=31536000, immutable",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
