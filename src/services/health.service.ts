import { formatIstDateTime, toIstDateString } from "@/lib/time/ist";
import { healthRepository } from "@/repositories/health.repository";

export interface HealthStatusResult {
  ok: boolean;
  database: "connected" | "unreachable";
  istDate: string;
  istTime: string;
}

export async function checkSystemHealth(
  repo: { pingDatabase: () => Promise<boolean> } = healthRepository
): Promise<HealthStatusResult> {
  const now = new Date();
  const istDate = toIstDateString(now);
  const istTime = formatIstDateTime(now);

  try {
    await repo.pingDatabase();
    return {
      ok: true,
      database: "connected",
      istDate,
      istTime,
    };
  } catch {
    return {
      ok: false,
      database: "unreachable",
      istDate,
      istTime,
    };
  }
}
