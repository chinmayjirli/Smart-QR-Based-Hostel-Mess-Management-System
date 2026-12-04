import { NextRequest, NextResponse } from "next/server";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function isSameOriginRequest(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  if (!origin) {
    // Non-browser clients (cron/curl) or same-origin requests without Origin header;
    // browser cross-site POST/PUT/PATCH/DELETE always send Origin.
    const secFetchSite = req.headers.get("sec-fetch-site");
    if (secFetchSite === "cross-site") {
      return false;
    }
    return true;
  }

  let originHost: string;
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    return false;
  }

  const forwardedHost = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim().toLowerCase();
  const host = (forwardedHost || req.headers.get("host") || "").toLowerCase();
  return Boolean(host) && originHost === host;
}

export function middleware(req: NextRequest) {
  if (
    req.nextUrl.pathname.startsWith("/api/") &&
    !req.nextUrl.pathname.startsWith("/api/cron/") &&
    MUTATING_METHODS.has(req.method)
  ) {
    if (!isSameOriginRequest(req)) {
      return NextResponse.json(
        { error: { code: "CSRF_FORBIDDEN", message: "Cross-origin state mutation blocked." } },
        { status: 403 }
      );
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/api/:path*"],
};
