import { validateStartupEnv } from "@/lib/env";

export function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    validateStartupEnv(process.env);
  }
}
