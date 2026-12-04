import { execFileSync, execSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";

function assertSafeTestUrl(testUrl: string) {
  if (
    (process.env.DATABASE_URL && testUrl === process.env.DATABASE_URL) ||
    (process.env.DIRECT_URL && testUrl === process.env.DIRECT_URL)
  ) {
    if (!testUrl.includes("test")) {
      throw new Error(
        "Refusing to run integration tests: TEST_DATABASE_URL matches DATABASE_URL/DIRECT_URL without a test database/schema name."
      );
    }
  }
}

async function stopPgCleanly(tempDataDir: string, pg: EmbeddedPostgres | null) {
  if (!pg) return;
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
    // Fallback to pg.stop() with timeout
  }

  await Promise.race([
    pg.stop().catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ]);
  await fs.rm(tempDataDir, { recursive: true, force: true }).catch(() => undefined);
}

async function main() {
  const existingTestUrl = process.env.TEST_DATABASE_URL;
  let pg: EmbeddedPostgres | null = null;
  let testUrl = existingTestUrl ?? "";
  const tempDataDir = path.join(os.tmpdir(), `mess-pg-test-${process.pid}`);
  const testPort = 55433;

  try {
    if (existingTestUrl) {
      assertSafeTestUrl(existingTestUrl);
      console.info("Using external TEST_DATABASE_URL for integration tests.");
    } else {
      await fs.rm(tempDataDir, { recursive: true, force: true });
      pg = new EmbeddedPostgres({
        databaseDir: tempDataDir,
        user: "postgres",
        password: "postgres",
        port: testPort,
        persistent: true,
        initdbFlags: ["--encoding=UTF8", "--no-locale"],
      });
      await pg.initialise();
      await pg.start();
      await pg.createDatabase("mess_test");
      testUrl = `postgresql://postgres:postgres@127.0.0.1:${testPort}/mess_test`;
      console.info(`Started dedicated temporary PostgreSQL test instance on port ${testPort}.`);
    }

    const childEnv: NodeJS.ProcessEnv = {
      ...process.env,
      NODE_ENV: "test",
      DATABASE_URL: testUrl,
      DIRECT_URL: testUrl,
      TEST_DATABASE_URL: testUrl,
      SESSION_SECRET:
        process.env.SESSION_SECRET ??
        "integration-test-session-secret-0123456789abcdef0123456789abcdef",
      PHONE_ENCRYPTION_KEY:
        process.env.PHONE_ENCRYPTION_KEY ??
        "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    };

    execSync("npx prisma migrate deploy", {
      stdio: "inherit",
      env: childEnv,
    });

    execSync("npx vitest run --config vitest.integration.config.ts", {
      stdio: "inherit",
      env: childEnv,
    });
  } finally {
    await stopPgCleanly(tempDataDir, pg);
  }
}

main()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    console.error("Integration test runner failed:", err);
    process.exit(1);
  });
