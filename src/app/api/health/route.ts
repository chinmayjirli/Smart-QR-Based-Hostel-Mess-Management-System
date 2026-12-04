import { NextResponse } from "next/server";
import { checkSystemHealth } from "@/services/health.service";

export const dynamic = "force-dynamic";

export async function GET() {
  const health = await checkSystemHealth();
  return NextResponse.json(health, { status: health.ok ? 200 : 503 });
}
