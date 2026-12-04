import { NextRequest, NextResponse } from "next/server";
import { checkSystemHealth } from "@/services/health.service";

export const dynamic = "force-dynamic";

/**
 * Daily keep-alive cron (the ONLY cron used in this application).
 * Keeps Supabase free-tier database active; never used for business state transitions.
 */
export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (process.env.NODE_ENV === "production" && !cronSecret && process.env.VERCEL === "1") {
    return NextResponse.json({ error: "CRON_SECRET not configured" }, { status: 500 });
  }
  if (cronSecret) {
    const auth = req.headers.get("authorization");
    if (auth !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  const health = await checkSystemHealth();
  return NextResponse.json(
    {
      cron: "keep-alive",
      ...health,
    },
    { status: health.ok ? 200 : 503 }
  );
}
