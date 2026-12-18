import { Role } from "@prisma/client";
import { NextResponse } from "next/server";
import { geminiProvider } from "@/lib/ai/gemini-provider";
import { isNvidiaProviderConfigured, nvidiaProvider } from "@/lib/ai/nvidia-provider";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireAuth(Role.ADMIN);

    const geminiConfigured = geminiProvider.isEnabledAndConfigured();
    const nvidiaEnabled = process.env.NVIDIA_ENABLED?.trim().toLowerCase() === "true";
    const nvidiaConfigured = isNvidiaProviderConfigured();

    return NextResponse.json(
      {
        gemini: {
          role: "PRIMARY",
          enabled: true,
          configured: geminiConfigured,
          model: geminiProvider.getModelName(),
        },
        nvidia: {
          role: "SECONDARY_OPTIONAL",
          enabled: nvidiaEnabled,
          configured: nvidiaConfigured,
          model: nvidiaConfigured ? nvidiaProvider.getModelName() : null,
        },
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
