import { isDemoMode } from "@/lib/env";
import { formatIstDateTime, toIstDateString } from "@/lib/time/ist";
import { healthRepository } from "@/repositories/health.repository";

export interface HealthStatusResult {
  ok: boolean;
  database: "connected" | "unreachable";
  demoMode: boolean;
  istDate: string;
  istTime: string;
}

export async function checkSystemHealth(
  repo: { pingDatabase: () => Promise<boolean> } = healthRepository
): Promise<HealthStatusResult> {
  const now = new Date();
  const istDate = toIstDateString(now);
  const istTime = formatIstDateTime(now);
  const demoMode = isDemoMode();

  try {
    await repo.pingDatabase();
    return {
      ok: true,
      database: "connected",
      demoMode,
      istDate,
      istTime,
    };
  } catch {
    return {
      ok: false,
      database: "unreachable",
      demoMode,
      istDate,
      istTime,
    };
  }
}
