import fs from "node:fs/promises";
import nodemailer, { type Transporter } from "nodemailer";
import { validateGmailEnv, type GmailValidatedConfig } from "@/lib/email/config";
import type { EmailProvider, SendEmailInput } from "@/lib/email/types";
import { ServiceUnavailableError } from "@/lib/errors";

export const SMTP_CONNECTION_TIMEOUT_MS = 10_000;
export const SMTP_GREETING_TIMEOUT_MS = 10_000;
export const OTP_BUSY_MESSAGE = "Email service is busy, please try again later";

export function buildGmailTransportOptions(config: GmailValidatedConfig) {
  return {
    host: "smtp.gmail.com" as const,
    port: 465,
    secure: true,
    pool: false,
    connectionTimeout: SMTP_CONNECTION_TIMEOUT_MS,
    greetingTimeout: SMTP_GREETING_TIMEOUT_MS,
    auth: {
      user: config.gmailUser,
      pass: config.gmailAppPassword,
    },
  };
}

interface SmtpErrorLike {
  code?: unknown;
  responseCode?: unknown;
  response?: unknown;
  message?: unknown;
}

function asSmtpError(err: unknown): SmtpErrorLike {
  return typeof err === "object" && err !== null ? (err as SmtpErrorLike) : {};
}

export function isGmailAuthError(err: unknown): boolean {
  const e = asSmtpError(err);
  const code = typeof e.code === "string" ? e.code.toUpperCase() : "";
  const respCode = typeof e.responseCode === "number" ? e.responseCode : 0;
  const resp = typeof e.response === "string" ? e.response : "";
  const msg = err instanceof Error ? err.message : "";
  return code === "EAUTH" || respCode === 535 || /\b535\b/.test(resp) || /\b535\b/.test(msg);
}

export function isGmailDailyLimitError(err: unknown): boolean {
  const e = asSmtpError(err);
  const respCode = typeof e.responseCode === "number" ? e.responseCode : 0;
  const resp = typeof e.response === "string" ? e.response : "";
  const msg = err instanceof Error ? err.message : "";
  const combined = `${resp} ${msg}`;
  return (
    (respCode === 550 || /\b550\b/.test(combined)) &&
    (/5\.4\.5/.test(combined) || /daily user sending limit/i.test(combined))
  );
}

export function isSmtpTimeoutOrTransientError(err: unknown): boolean {
  const e = asSmtpError(err);
  const code = typeof e.code === "string" ? e.code.toUpperCase() : "";
  const msg = err instanceof Error ? err.message : "";
  return (
    code === "ETIMEDOUT" ||
    code === "ESOCKET" ||
    code === "ECONNECTION" ||
    code === "ECONNRESET" ||
    code === "ECONNREFUSED" ||
    /timed?\s*out/i.test(msg)
  );
}

export function createGmailProvider(options?: {
  config?: GmailValidatedConfig;
  transporter?: Transporter;
  onQuotaExhausted?: () => Promise<void>;
  env?: Record<string, string | undefined>;
}): EmailProvider {
  return {
    name: "gmail",
    async send(input: SendEmailInput): Promise<void> {
      const config = options?.config ?? validateGmailEnv(options?.env);
      const transporter =
        options?.transporter ?? nodemailer.createTransport(buildGmailTransportOptions(config));

      const mailOptions = {
        from: config.fromAddress,
        replyTo: config.fromAddress,
        to: input.to,
        subject: input.subject,
        text: input.text,
        html: input.html,
      };

      const maxAttempts = 2; // Initial send + at most one retry on timeout/transient errors
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          await transporter.sendMail(mailOptions);
          return;
        } catch (err) {
          if (isGmailAuthError(err)) {
            console.error("Gmail authentication failed, check the app password");
            throw new ServiceUnavailableError(
              "Unable to send email right now. Please try again later.",
              "EMAIL_AUTH_FAILED"
            );
          }

          if (isGmailDailyLimitError(err)) {
            if (options?.onQuotaExhausted) {
              await options.onQuotaExhausted().catch(() => undefined);
            }
            throw new ServiceUnavailableError(OTP_BUSY_MESSAGE, "EMAIL_QUOTA_EXCEEDED");
          }

          if (isSmtpTimeoutOrTransientError(err) && attempt < maxAttempts) {
            continue;
          }

          if (isSmtpTimeoutOrTransientError(err)) {
            throw new ServiceUnavailableError(
              "Email service timed out, please try again later.",
              "EMAIL_TIMEOUT"
            );
          }

          throw new ServiceUnavailableError(
            "Unable to send email right now. Please try again later.",
            "EMAIL_DELIVERY_FAILED"
          );
        }
      }
    },
  };
}

export function createConsoleProvider(
  env: Record<string, string | undefined> = process.env
): EmailProvider {
  return {
    name: "console",
    async send(input: SendEmailInput): Promise<void> {
      if (env.NODE_ENV === "production") {
        throw new ServiceUnavailableError(
          "Console email provider cannot run in production.",
          "EMAIL_CONFIG_ERROR"
        );
      }

      console.info(
        `[EMAIL:CONSOLE] Purpose=${input.purpose} | To=${input.to} | Subject=${input.subject} | ${input.text}`
      );

      const capturePath = env.E2E_OTP_CAPTURE_FILE;
      if (capturePath) {
        await fs.appendFile(
          capturePath,
          JSON.stringify({
            toEmail: input.to,
            subject: input.subject,
            textContent: input.text,
          }) + "\n",
          "utf8"
        );
      }
    },
  };
}
