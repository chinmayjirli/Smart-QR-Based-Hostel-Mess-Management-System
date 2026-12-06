import { execFileSync, execSync, spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";

async function waitForServer(url: string, timeoutMs = 60_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // wait
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function main() {
  const port = 3001;
  const pgPort = 55434;
  const tempDataDir = path.join(os.tmpdir(), `mess-pg-e2e-${process.pid}`);
  const otpCaptureFile = path.join(os.tmpdir(), `mess-e2e-otps-${process.pid}.jsonl`);

  await fs.rm(tempDataDir, { recursive: true, force: true });
  await fs.writeFile(otpCaptureFile, "", "utf8");

  const pg = new EmbeddedPostgres({
    databaseDir: tempDataDir,
    user: "postgres",
    password: "postgres",
    port: pgPort,
    persistent: true,
    initdbFlags: ["--encoding=UTF8", "--no-locale"],
  });

  let serverProc: ChildProcess | null = null;

  try {
    await pg.initialise();
    await pg.start();
    await pg.createDatabase("mess_e2e");

    const dbUrl = `postgresql://postgres:postgres@127.0.0.1:${pgPort}/mess_e2e`;
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      NODE_ENV: "test",
      DATABASE_URL: dbUrl,
      DIRECT_URL: dbUrl,
      SESSION_SECRET: "e2e-test-session-secret-0123456789abcdef0123456789abcdef",
      PHONE_ENCRYPTION_KEY: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      DEMO_MODE: "true",
      DEMO_DATABASE: "true",
      EMAIL_DRIVER: "console",
      E2E_OTP_CAPTURE_FILE: otpCaptureFile,
      NEXT_PUBLIC_PENDING_POLL_MS: "500",
      NEXT_PUBLIC_ADMIN_POLL_MS: "2000",
      ADMIN_SEED_EMAIL: "admin@example.edu",
      ADMIN_SEED_PASSWORD: "ChangeMeStrongPass123!",
      PLAYWRIGHT_BASE_URL: `http://localhost:${port}`,
      PLAYWRIGHT_SKIP_SERVER: "1",
    };

    execSync("npx prisma migrate deploy", { stdio: "inherit", env });
    execSync("npm run demo:seed -- --skip-photos", { stdio: "inherit", env });

    serverProc = spawn("npx", ["next", "dev", "-p", String(port)], {
      stdio: "inherit",
      shell: true,
      env: { ...env, NODE_ENV: "development" },
    });

    await waitForServer(`http://localhost:${port}/api/health`);
    execSync("npx playwright test", { stdio: "inherit", env });
  } finally {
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
    await fs.rm(otpCaptureFile, { force: true }).catch(() => undefined);
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("E2E full runner failed:", err);
    process.exit(1);
  });
