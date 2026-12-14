export const SCANNER_ROUTE = "/admin/scanner";

export const DEFAULT_PERMISSIONS_POLICY = "camera=(), microphone=(), geolocation=()";

export const SCANNER_PERMISSIONS_POLICY = "camera=(self), microphone=(), geolocation=()";

export function buildCspHeader(isProd: boolean): string {
  const scriptSrc = isProd
    ? "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://challenges.cloudflare.com"
    : "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' https://challenges.cloudflare.com";

  return [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://*.supabase.co",
    "font-src 'self' data:",
    "connect-src 'self' blob: https://challenges.cloudflare.com",
    "worker-src 'self' blob:",
    "child-src 'self' blob:",
    "frame-src https://challenges.cloudflare.com",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export function buildSecurityHeadersConfig(isProd: boolean) {
  const cspHeader = buildCspHeader(isProd);

  const sharedHeaders = [
    { key: "Content-Security-Policy", value: cspHeader },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Strict-Transport-Security",
      value: "max-age=63072000; includeSubDomains; preload",
    },
  ];

  return [
    {
      source: "/(.*)",
      headers: [...sharedHeaders, { key: "Permissions-Policy", value: DEFAULT_PERMISSIONS_POLICY }],
    },
    {
      source: SCANNER_ROUTE,
      headers: [...sharedHeaders, { key: "Permissions-Policy", value: SCANNER_PERMISSIONS_POLICY }],
    },
  ];
}

export function buildPwaHeadersConfig(isProd: boolean) {
  const cspHeader = buildCspHeader(isProd);

  const sharedHeaders = [
    { key: "Content-Security-Policy", value: cspHeader },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Strict-Transport-Security",
      value: "max-age=63072000; includeSubDomains; preload",
    },
    { key: "Permissions-Policy", value: DEFAULT_PERMISSIONS_POLICY },
  ];

  return [
    {
      source: "/sw.js",
      headers: [
        ...sharedHeaders,
        { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
        { key: "Service-Worker-Allowed", value: "/" },
      ],
    },
    {
      source: "/manifest.webmanifest",
      headers: [...sharedHeaders, { key: "Cache-Control", value: "public, max-age=3600" }],
    },
  ];
}
