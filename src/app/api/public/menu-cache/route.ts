import { NextResponse } from "next/server";
import { toIstDateString } from "@/lib/time/ist";
import { getResolvedMenuForRange } from "@/services/menu.service";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const todayIst = toIstDateString();
    const menu = await getResolvedMenuForRange(todayIst, 14);
    return NextResponse.json(menu, {
      status: 200,
      headers: {
        "Cache-Control": "public, s-maxage=300, stale-while-revalidate=3600",
      },
    });
  } catch {
    return NextResponse.json({ error: "Unable to refresh menu cache." }, { status: 503 });
  }
}
