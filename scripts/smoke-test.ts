/**
 * Deployment Smoke-Test Script
 * Usage:
 *   npm run smoke-test -- https://your-app.vercel.app
 *   SMOKE_TEST_URL=http://localhost:3000 npm run smoke-test
 */

const REQUIRED_SECURITY_HEADERS = [
  "content-security-policy",
  "x-frame-options",
  "x-content-type-options",
  "referrer-policy",
  "permissions-policy",
  "strict-transport-security",
] as const;

interface CheckResult {
  name: string;
  passed: boolean;
  detail: string;
}

function normalizeBaseUrl(raw: string | undefined): string {
  const candidate = raw?.trim() || process.env.SMOKE_TEST_URL?.trim();
  if (!candidate) {
    throw new Error(
      "Usage: npm run smoke-test -- <base-url> (or set SMOKE_TEST_URL=https://your-app.vercel.app)"
    );
  }
  return candidate.replace(/\/+$/, "");
}

function verifySecurityHeaders(headers: Headers): string[] {
  const missing: string[] = [];
  for (const h of REQUIRED_SECURITY_HEADERS) {
    if (!headers.get(h)) {
      missing.push(h);
    }
  }
  if (headers.get("x-frame-options")?.toUpperCase() !== "DENY") {
    missing.push("x-frame-options!=DENY");
  }
  if (headers.get("x-powered-by")) {
    missing.push("x-powered-by-must-be-removed");
  }
  return missing;
}

async function runSmokeTests(baseUrl: string): Promise<CheckResult[]> {
  const results: CheckResult[] = [];

  // 1. Health endpoint
  const healthRes = await fetch(`${baseUrl}/api/health`);
  const healthJson = (await healthRes.json().catch(() => null)) as {
    ok?: boolean;
    database?: string;
  } | null;
  const healthMissingHeaders = verifySecurityHeaders(healthRes.headers);
  results.push({
    name: "GET /api/health",
    passed:
      healthRes.status === 200 &&
      healthJson?.ok === true &&
      healthJson?.database === "connected" &&
      healthMissingHeaders.length === 0,
    detail: `status=${healthRes.status}, ok=${String(healthJson?.ok)}, db=${String(healthJson?.database)}, missingHeaders=${healthMissingHeaders.join(",") || "none"}`,
  });

  // 2. Public home page (today's menu)
  const homeRes = await fetch(`${baseUrl}/`);
  const homeHtml = await homeRes.text();
  const homeHeaders = verifySecurityHeaders(homeRes.headers);
  results.push({
    name: "GET / (Home & Today's Menu)",
    passed: homeRes.status === 200 && homeHtml.length > 200 && homeHeaders.length === 0,
    detail: `status=${homeRes.status}, bytes=${homeHtml.length}, missingHeaders=${homeHeaders.join(",") || "none"}`,
  });

  // 3. Register page
  const regRes = await fetch(`${baseUrl}/register`);
  const regHtml = await regRes.text();
  const regHeaders = verifySecurityHeaders(regRes.headers);
  results.push({
    name: "GET /register",
    passed:
      regRes.status === 200 && /register|student|mess/i.test(regHtml) && regHeaders.length === 0,
    detail: `status=${regRes.status}, missingHeaders=${regHeaders.join(",") || "none"}`,
  });

  // 4. Admin login page
  const adminLoginRes = await fetch(`${baseUrl}/admin/login`);
  const adminLoginHtml = await adminLoginRes.text();
  const adminHeaders = verifySecurityHeaders(adminLoginRes.headers);
  results.push({
    name: "GET /admin/login",
    passed:
      adminLoginRes.status === 200 && /admin/i.test(adminLoginHtml) && adminHeaders.length === 0,
    detail: `status=${adminLoginRes.status}, missingHeaders=${adminHeaders.join(",") || "none"}`,
  });

  // 5. Unauthenticated admin API rejected (401)
  const unauthAdminApi = await fetch(`${baseUrl}/api/admin/students`);
  results.push({
    name: "GET /api/admin/students (unauthenticated lock check)",
    passed: unauthAdminApi.status === 401,
    detail: `status=${unauthAdminApi.status} (expected 401)`,
  });

  return results;
}

async function main() {
  const baseUrl = normalizeBaseUrl(process.argv[2]);
  console.info(`Running deployment smoke test against ${baseUrl}...`);
  const results = await runSmokeTests(baseUrl);

  console.info("\nCheck                                              | Status | Details");
  console.info("---------------------------------------------------+--------+--------");
  for (const r of results) {
    console.info(`${r.name.padEnd(50)} | ${r.passed ? "PASS" : "FAIL"}   | ${r.detail}`);
  }

  const failed = results.filter((r) => !r.passed);
  if (failed.length > 0) {
    throw new Error(`${failed.length} smoke check(s) failed.`);
  }
  console.info("\nAll deployment smoke checks passed cleanly.");
}

main().catch((err) => {
  console.error("Smoke test failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
