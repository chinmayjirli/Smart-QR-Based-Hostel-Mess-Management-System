import { isReservedEmailDomain, resolveEmailDriver } from "@/lib/email/config";
import {
  createConsoleProvider,
  createGmailProvider,
  OTP_BUSY_MESSAGE,
} from "@/lib/email/providers";
import { checkEmailQuota, prismaEmailQuotaStore, type EmailQuotaStore } from "@/lib/email/quota";
import type { EmailProvider, SendEmailInput, SendEmailResult } from "@/lib/email/types";
import { ServiceUnavailableError } from "@/lib/errors";

export * from "@/lib/email/types";
export {
  buildGmailTransportOptions,
  createConsoleProvider,
  createGmailProvider,
  OTP_BUSY_MESSAGE,
} from "@/lib/email/providers";
export {
  getAppEmailName,
  isReservedEmailDomain,
  resolveEmailDriver,
  stripAppPasswordSpaces,
  validateGmailEnv,
} from "@/lib/email/config";
export {
  checkEmailQuota,
  GMAIL_DAILY_TOTAL_LIMIT,
  NOTIFICATION_DAILY_BUDGET,
  OTP_DAILY_BUDGET,
  prismaEmailQuotaStore,
  type EmailQuotaStore,
} from "@/lib/email/quota";
export { buildNotificationEmail, buildOtpEmail, escapeHtml } from "@/lib/email/templates";

function isDatabaseUnavailableInTestConsole(err: unknown, isTestConsole: boolean): boolean {
  if (!isTestConsole) return false;
  if (!(err instanceof Error)) return false;
  return (
    err.name === "PrismaClientInitializationError" ||
    /Can't reach database server|Environment variable not found: DATABASE_URL|P1001|P1000/i.test(
      err.message
    )
  );
}

/**
 * Single entry point for all outgoing emails (OTP and notifications).
 * Enforces the 24-hour Gmail quota budget (OTP <= 480/day priority; notifications <= 400/day)
 * and routes through either Gmail SMTP or local console logging.
 */
export async function sendEmail(
  input: SendEmailInput,
  deps?: {
    provider?: EmailProvider;
    quotaStore?: EmailQuotaStore;
    env?: Record<string, string | undefined>;
    now?: Date;
  }
): Promise<SendEmailResult> {
  const env = deps?.env ?? process.env;
  const driver = deps?.provider?.name ?? resolveEmailDriver(env);
  const quotaStore = deps?.quotaStore ?? prismaEmailQuotaStore;

  if (isReservedEmailDomain(input.to)) {
    console.info(`[EMAIL] skipped (reserved domain): ${input.to} (purpose=${input.purpose})`);
    return {
      delivered: false,
      provider: driver,
      skippedReason: "reserved_domain",
    };
  }

  const isTestConsoleWithoutInjectedStore =
    !deps?.quotaStore && driver === "console" && env.NODE_ENV === "test";

  const provider: EmailProvider =
    deps?.provider ??
    (driver === "gmail"
      ? createGmailProvider({
          env,
          onQuotaExhausted: () => quotaStore.markExhausted(deps?.now),
        })
      : createConsoleProvider(env));

  const skipDbInUnitTestConsole = isTestConsoleWithoutInjectedStore && !env.DATABASE_URL;

  let quotaCheck: { allowed: boolean; reason?: string } = { allowed: true };
  if (!skipDbInUnitTestConsole) {
    try {
      quotaCheck = await checkEmailQuota(input.purpose, quotaStore, deps?.now);
    } catch (err) {
      if (!isDatabaseUnavailableInTestConsole(err, isTestConsoleWithoutInjectedStore)) {
        throw err;
      }
    }
  }

  if (!quotaCheck.allowed) {
    if (input.purpose === "notification") {
      return {
        delivered: false,
        provider: provider.name,
        skippedReason: quotaCheck.reason ?? "notification_budget_exhausted",
      };
    }
    throw new ServiceUnavailableError(OTP_BUSY_MESSAGE, "EMAIL_QUOTA_EXCEEDED");
  }

  await provider.send(input);

  if (!skipDbInUnitTestConsole) {
    try {
      await quotaStore.recordSent(input.purpose, deps?.now);
    } catch (err) {
      if (!isDatabaseUnavailableInTestConsole(err, isTestConsoleWithoutInjectedStore)) {
        throw err;
      }
    }
  }

  return {
    delivered: provider.name === "gmail",
    provider: provider.name,
  };
}
