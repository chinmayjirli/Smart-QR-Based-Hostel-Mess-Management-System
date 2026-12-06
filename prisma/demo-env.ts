import fs from "node:fs";
import path from "node:path";

/**
 * Loads `.env.local` for CLI seed/reset/verify commands without overwriting
 * variables explicitly passed in `process.env`.
 */
export function loadLocalEnvForCli(rootDir: string = process.cwd()): void {
  const localEnvPath = path.join(rootDir, ".env.local");
  if (!fs.existsSync(localEnvPath)) return;

  const content = fs.readFileSync(localEnvPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}
