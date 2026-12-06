import { execFileSync, execSync, spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { ApprovalStatus, MealType, PrismaClient, Role } from "@prisma/client";
import EmbeddedPostgres from "embedded-postgres";
import { createSessionToken, SESSION_COOKIE_NAME } from "../src/lib/auth/session";
import { toIstDateString } from "../src/lib/time/ist";
import { seedDemoDataset } from "../prisma/demo-seed";

interface SampleMetric {
  endpoint: string;
  status: number;
  durationMs: number;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Math.round(sorted[idx]!);
}

async function waitForServer(url: string, timeoutMs = 60_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function timedFetch(
  url: string,
  init: RequestInit,
  endpoint: string
): Promise<{
  metric: SampleMetric;
  json: unknown;
}> {
  const t0 = performance.now();
  const res = await fetch(url, init);
  const durationMs = performance.now() - t0;
  const json = await res.json().catch(() => null);
  return {
    metric: { endpoint, status: res.status, durationMs },
    json,
  };
}

async function main() {
  const port = 3002;
  const pgPort = 55435;
  const tempDataDir = path.join(os.tmpdir(), `mess-pg-load-${process.pid}`);
  await fs.rm(tempDataDir, { recursive: true, force: true });

  const pg = new EmbeddedPostgres({
    databaseDir: tempDataDir,
    user: "postgres",
    password: "postgres",
    port: pgPort,
    persistent: true,
    initdbFlags: ["--encoding=UTF8", "--no-locale"],
  });

  let serverProc: ChildProcess | null = null;
  let prisma: PrismaClient | null = null;

  try {
    await pg.initialise();
    await pg.start();
    await pg.createDatabase("mess_load");

    const dbUrl = `postgresql://postgres:postgres@127.0.0.1:${pgPort}/mess_load`;
    const secret = "load-test-session-secret-0123456789abcdef0123456789abcdef";
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      NODE_ENV: "test",
      DATABASE_URL: dbUrl,
      DIRECT_URL: dbUrl,
      SESSION_SECRET: secret,
      PHONE_ENCRYPTION_KEY: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      DEMO_MODE: "true",
      DEMO_DATABASE: "true",
    };

    execSync("npx prisma migrate deploy", { stdio: "inherit", env });

    prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    await seedDemoDataset(prisma);

    const adminUser = await prisma.user.findFirstOrThrow({ where: { role: Role.ADMIN } });
    const approvedStudents = await prisma.studentProfile.findMany({
      where: { approvalStatus: ApprovalStatus.APPROVED },
      include: { user: true },
      take: 15,
    });

    process.env.SESSION_SECRET = secret;
    const adminSession = createSessionToken({
      userId: adminUser.id,
      role: Role.ADMIN,
      sessionVersion: adminUser.sessionVersion,
    });
    const studentCookies = approvedStudents.map((s) => {
      const tok = createSessionToken({
        userId: s.userId,
        role: Role.STUDENT,
        sessionVersion: s.user.sessionVersion,
      });
      return `${SESSION_COOKIE_NAME}=${tok.token}`;
    });

    serverProc = spawn("npx", ["next", "start", "-p", String(port)], {
      stdio: "inherit",
      shell: true,
      env: { ...env, NODE_ENV: "production" },
    });

    const baseUrl = `http://127.0.0.1:${port}`;
    await waitForServer(`${baseUrl}/api/health`);

    const todayIst = toIstDateString();
    const metrics: SampleMetric[] = [];
    const totalStart = performance.now();

    // Burst 1: All approved students (11-15) concurrently load profile, 7-day menu, and issue QR
    const studentCalls = studentCookies.map(async (cookie) => {
      const headers = { cookie, "Content-Type": "application/json" };
      const p = await timedFetch(
        `${baseUrl}/api/student/profile`,
        { headers },
        "GET /api/student/profile"
      );
      const m = await timedFetch(
        `${baseUrl}/api/student/menu?days=7`,
        { headers },
        "GET /api/student/menu"
      );
      const q = await timedFetch(
        `${baseUrl}/api/student/qr`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({ mealDate: todayIst, mealType: MealType.LUNCH }),
        },
        "POST /api/student/qr"
      );
      metrics.push(p.metric, m.metric, q.metric);
      return (q.json as { rotatingToken?: string } | null)?.rotatingToken ?? null;
    });

    const tokens = (await Promise.all(studentCalls)).filter((t): t is string => Boolean(t));

    // Burst 2: Admin scanner scans all issued QR tokens concurrently + fetches dashboard & 3m report
    const adminCookie = `${SESSION_COOKIE_NAME}=${adminSession.token}`;
    const adminHeaders = { cookie: adminCookie, "Content-Type": "application/json" };

    const scanCalls = tokens.map(async (token) => {
      const s = await timedFetch(
        `${baseUrl}/api/admin/scanner/scan`,
        { method: "POST", headers: adminHeaders, body: JSON.stringify({ token }) },
        "POST /api/admin/scanner/scan"
      );
      metrics.push(s.metric);
    });

    const reportCall = timedFetch(
      `${baseUrl}/api/admin/reports?range=3m&view=day`,
      { headers: adminHeaders },
      "GET /api/admin/reports"
    ).then((r) => metrics.push(r.metric));

    await Promise.all([...scanCalls, reportCall]);

    const totalMs = Math.round(performance.now() - totalStart);
    const durations = metrics.map((m) => m.durationMs).sort((a, b) => a - b);
    const errors = metrics.filter((m) => m.status >= 500 || m.status === 401 || m.status === 403);

    console.info("\n=== 15-Student Concurrent Load Test Report ===");
    console.info(`Concurrent Student Profiles Simulated: ${studentCookies.length}`);
    console.info(`Total HTTP Requests: ${metrics.length}`);
    console.info(`2xx/4xx Expected Responses: ${metrics.length - errors.length}`);
    console.info(`Unexpected Auth/5xx Errors: ${errors.length}`);
    console.info(`Total Elapsed Time: ${totalMs} ms`);
    console.info(
      `Throughput: ${((metrics.length / Math.max(1, totalMs)) * 1000).toFixed(1)} req/s`
    );
    console.info(
      `Latency (ms) — p50: ${percentile(durations, 50)} ms | p95: ${percentile(durations, 95)} ms | max: ${Math.round(durations.at(-1) ?? 0)} ms`
    );

    if (errors.length > 0) {
      throw new Error(`Load test observed ${errors.length} unexpected errors.`);
    }
  } finally {
    await prisma?.$disconnect();
    if (serverProc?.pid) {
      if (process.platform === "win32") {
        try {
          execFileSync("taskkill", ["/pid", String(serverProc.pid), "/f", "/t"], {
            stdio: "ignore",
          });
        } catch {
          // ignore
        }
      } else {
        serverProc.kill("SIGTERM");
      }
    }
    try {
      if (process.platform === "win32") {
        const pgCtl = path.resolve(
          process.cwd(),
          "node_modules/@embedded-postgres/windows-x64/native/bin/pg_ctl.exe"
        );
        execFileSync(pgCtl, ["-D", tempDataDir, "stop", "-m", "immediate"], {
          stdio: "ignore",
          timeout: 5000,
        });
      }
    } catch {
      // ignore
    }
    await Promise.race([pg.stop().catch(() => undefined), new Promise((r) => setTimeout(r, 3000))]);
    await fs.rm(tempDataDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("Load test failed:", err);
    process.exit(1);
  });
