import nodemailer, { type Transporter } from "nodemailer";
import { describe, expect, it, vi } from "vitest";
import {
  buildGmailTransportOptions,
  buildNotificationEmail,
  buildOtpEmail,
  createConsoleProvider,
  createGmailProvider,
  isReservedEmailDomain,
  NOTIFICATION_DAILY_BUDGET,
  OTP_BUSY_MESSAGE,
  OTP_DAILY_BUDGET,
  resolveEmailDriver,
  sendEmail,
  stripAppPasswordSpaces,
  validateGmailEnv,
  type EmailPurpose,
  type EmailQuotaStore,
} from "@/lib/email";

function createInMemoryQuotaStore(initialSentCount = 0): EmailQuotaStore & {
  records: Array<{ purpose: string; sentAt: Date }>;
  exhaustedAt: Date | null;
} {
  const now = new Date("2026-12-06T12:00:00.000Z");
  const records: Array<{ purpose: string; sentAt: Date }> = Array.from(
    { length: initialSentCount },
    () => ({ purpose: "notification", sentAt: now })
  );
  let exhaustedAt: Date | null = null;

  return {
    records,
    get exhaustedAt() {
      return exhaustedAt;
    },
    async countSentLast24h(since: Date) {
      return records.filter((r) => r.sentAt >= since).length;
    },
    async isMarkedExhausted(since: Date) {
      return exhaustedAt !== null && exhaustedAt >= since;
    },
    async recordSent(purpose: EmailPurpose, sentAt: Date = now) {
      records.push({ purpose, sentAt });
    },
    async markExhausted(at: Date = now) {
      exhaustedAt = at;
    },
  };
}

describe("email module (Gmail SMTP + console)", () => {
  it("strips spaces from Google app passwords and builds strict Gmail SMTP transport options", () => {
    expect(stripAppPasswordSpaces("abcd efgh ijkl mnop")).toBe("abcdefghijklmnop");

    const config = validateGmailEnv({
      GMAIL_USER: "portal@gmail.com",
      GMAIL_APP_PASSWORD: "abcd efgh ijkl mnop",
      EMAIL_FROM_NAME: "Hostel Mess Portal",
    });

    expect(config.gmailAppPassword).toBe("abcdefghijklmnop");
    expect(config.fromAddress).toBe("Hostel Mess Portal <portal@gmail.com>");

    const opts = buildGmailTransportOptions(config);
    expect(opts).toEqual({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      pool: false,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      auth: {
        user: "portal@gmail.com",
        pass: "abcdefghijklmnop",
      },
    });
  });

  it("delivers via Nodemailer jsonTransport with identical From and Reply-To", async () => {
    const config = validateGmailEnv({
      GMAIL_USER: "mess@gmail.com",
      GMAIL_APP_PASSWORD: "wxyz 1234 abcd 5678",
      EMAIL_FROM_NAME: "Hostel Mess Portal",
    });
    const jsonTransport = nodemailer.createTransport({ jsonTransport: true });
    const sendMailSpy = vi.spyOn(jsonTransport, "sendMail");
    const quotaStore = createInMemoryQuotaStore(0);

    const provider = createGmailProvider({ config, transporter: jsonTransport });
    const result = await sendEmail(
      {
        to: "student@example.edu",
        subject: "Your Hostel Mess Portal verification code",
        text: "Code: 123456",
        html: "<p>Code: 123456</p>",
        purpose: "otp",
      },
      { provider, quotaStore, now: new Date("2026-12-06T12:00:00.000Z") }
    );

    expect(result).toEqual({ delivered: true, provider: "gmail" });
    expect(sendMailSpy).toHaveBeenCalledTimes(1);

    const mailResult = await sendMailSpy.mock.results[0]!.value;
    const envelope = JSON.parse(mailResult.message);
    expect(envelope.from).toEqual({ name: "Hostel Mess Portal", address: "mess@gmail.com" });
    expect(envelope.replyTo).toEqual([{ name: "Hostel Mess Portal", address: "mess@gmail.com" }]);
    expect(quotaStore.records).toHaveLength(1);
    expect(quotaStore.records[0]!.purpose).toBe("otp");
  });

  it("validates Gmail env variables with Zod and never leaks secret values in errors", () => {
    const secretAttempt = "super secret short pass";
    let errorMsg = "";
    try {
      validateGmailEnv({
        GMAIL_USER: "not-an-email",
        GMAIL_APP_PASSWORD: secretAttempt,
      });
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : "";
    }

    expect(errorMsg).toContain("GMAIL_USER");
    expect(errorMsg).toContain("GMAIL_APP_PASSWORD");
    expect(errorMsg).not.toContain(secretAttempt);
    expect(errorMsg).not.toContain("not-an-email");
  });

  it("defaults EMAIL_DRIVER to console in test and forbids console in production", () => {
    expect(resolveEmailDriver({ NODE_ENV: "test" } as NodeJS.ProcessEnv)).toBe("console");
    expect(resolveEmailDriver({ NODE_ENV: "production" } as NodeJS.ProcessEnv)).toBe("gmail");
    expect(() =>
      resolveEmailDriver({ NODE_ENV: "production", EMAIL_DRIVER: "console" } as NodeJS.ProcessEnv)
    ).toThrow(/production/i);

    const consoleProd = createConsoleProvider({ NODE_ENV: "production" } as NodeJS.ProcessEnv);
    return expect(
      consoleProd.send({
        to: "a@example.edu",
        subject: "Test",
        text: "Hi",
        html: "<p>Hi</p>",
        purpose: "otp",
      })
    ).rejects.toThrow(/production/i);
  });

  it("builds clean plain OTP and notification templates without images or tracking links", () => {
    const otp = buildOtpEmail({ code: "482910", validMinutes: 5, appName: "MessMate" });
    expect(otp.subject).toBe("Your MessMate verification code");
    expect(otp.text).toContain("MessMate");
    expect(otp.text).toContain("482910");
    expect(otp.text).toContain("5 minutes");
    expect(otp.text).toContain("If you did not request this, ignore this email.");
    expect(otp.html).not.toMatch(/<img|<a\s|https?:\/\//i);

    const notif = buildNotificationEmail({
      title: "Plan Expiring <Soon>",
      body: "Please renew before Sunday.",
      appName: "MessMate",
    });
    expect(notif.subject).toBe("Plan Expiring <Soon>");
    expect(notif.html).toContain("&lt;Soon&gt;");
    expect(notif.html).not.toMatch(/<img|<a\s|https?:\/\//i);
  });

  it("enforces daily quota guard: notifications stop at 400 while OTPs retain priority up to 480", async () => {
    const now = new Date("2026-12-06T12:00:00.000Z");
    const quotaStore = createInMemoryQuotaStore(NOTIFICATION_DAILY_BUDGET);
    const jsonTransport = nodemailer.createTransport({ jsonTransport: true });
    const sendSpy = vi.spyOn(jsonTransport, "sendMail");
    const config = validateGmailEnv({
      GMAIL_USER: "mess@gmail.com",
      GMAIL_APP_PASSWORD: "abcd efgh ijkl mnop",
    });
    const provider = createGmailProvider({ config, transporter: jsonTransport });

    // Notification at 400 is skipped without calling SMTP
    const notifRes = await sendEmail(
      {
        to: "student@example.edu",
        subject: "Plan reminder",
        text: "Your plan ends soon",
        html: "<p>Your plan ends soon</p>",
        purpose: "notification",
      },
      { provider, quotaStore, now }
    );
    expect(notifRes).toEqual({
      delivered: false,
      provider: "gmail",
      skippedReason: "notification_budget_exhausted",
    });
    expect(sendSpy).not.toHaveBeenCalled();

    // OTP still succeeds while under 480
    const otpRes = await sendEmail(
      {
        to: "student@example.edu",
        subject: "Your MessMate verification code",
        text: "123456",
        html: "<p>123456</p>",
        purpose: "otp",
      },
      { provider, quotaStore, now }
    );
    expect(otpRes).toEqual({ delivered: true, provider: "gmail" });
    expect(sendSpy).toHaveBeenCalledTimes(1);

    // Exhaust OTP ceiling at 480
    const fullStore = createInMemoryQuotaStore(OTP_DAILY_BUDGET);
    await expect(
      sendEmail(
        {
          to: "student@example.edu",
          subject: "Your MessMate verification code",
          text: "123456",
          html: "<p>123456</p>",
          purpose: "otp",
        },
        { provider, quotaStore: fullStore, now }
      )
    ).rejects.toThrow(OTP_BUSY_MESSAGE);
  });

  it("maps SMTP 535 auth failures, 550 5.4.5 daily limits, and retries timeouts once", async () => {
    const now = new Date("2026-12-06T12:00:00.000Z");
    const config = validateGmailEnv({
      GMAIL_USER: "mess@gmail.com",
      GMAIL_APP_PASSWORD: "secret password xx",
    });

    // 1. 535 Authentication failure
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const authTransport = {
      sendMail: vi.fn().mockRejectedValue(
        Object.assign(new Error("Invalid login: 535-5.7.8 Username and Password not accepted"), {
          code: "EAUTH",
          responseCode: 535,
        })
      ),
    } as unknown as Transporter;

    const authProvider = createGmailProvider({ config, transporter: authTransport });
    let authErr = "";
    try {
      await sendEmail(
        { to: "a@example.edu", subject: "s", text: "t", html: "h", purpose: "otp" },
        { provider: authProvider, quotaStore: createInMemoryQuotaStore(0), now }
      );
    } catch (err) {
      authErr = err instanceof Error ? err.message : "";
    }
    expect(errSpy).toHaveBeenCalledWith("Gmail authentication failed, check the app password");
    expect(authErr).not.toContain("secret");
    errSpy.mockRestore();

    // 2. 550 5.4.5 Daily user sending limit marks quota exhausted persistently
    const quotaStore = createInMemoryQuotaStore(0);
    const limitTransport = {
      sendMail: vi.fn().mockRejectedValue(
        Object.assign(new Error("Daily user sending limit exceeded"), {
          responseCode: 550,
          response: "550 5.4.5 Daily user sending limit exceeded",
        })
      ),
    } as unknown as Transporter;

    const limitProvider = createGmailProvider({
      config,
      transporter: limitTransport,
      onQuotaExhausted: () => quotaStore.markExhausted(now),
    });

    await expect(
      sendEmail(
        { to: "a@example.edu", subject: "s", text: "t", html: "h", purpose: "otp" },
        { provider: limitProvider, quotaStore, now }
      )
    ).rejects.toThrow(OTP_BUSY_MESSAGE);
    expect(quotaStore.exhaustedAt).toEqual(now);

    // Next attempt is blocked immediately by quota guard before touching transporter
    await expect(
      sendEmail(
        { to: "a@example.edu", subject: "s", text: "t", html: "h", purpose: "otp" },
        { provider: limitProvider, quotaStore, now }
      )
    ).rejects.toThrow(OTP_BUSY_MESSAGE);
    expect((limitTransport.sendMail as ReturnType<typeof vi.fn>).mock.calls.length).toBe(1);

    // 3. Timeouts retry once then recover or fail gracefully
    const flakySendMail = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error("Connection timeout"), { code: "ETIMEDOUT" }))
      .mockResolvedValueOnce({ messageId: "ok-after-retry" });
    const flakyProvider = createGmailProvider({
      config,
      transporter: { sendMail: flakySendMail } as unknown as Transporter,
    });
    const retryStore = createInMemoryQuotaStore(0);
    const recovered = await sendEmail(
      { to: "a@example.edu", subject: "s", text: "t", html: "h", purpose: "otp" },
      { provider: flakyProvider, quotaStore: retryStore, now }
    );
    expect(recovered.delivered).toBe(true);
    expect(flakySendMail).toHaveBeenCalledTimes(2);

    const alwaysTimeoutSendMail = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error("Connection timeout"), { code: "ETIMEDOUT" }));
    const alwaysTimeoutProvider = createGmailProvider({
      config,
      transporter: { sendMail: alwaysTimeoutSendMail } as unknown as Transporter,
    });
    await expect(
      sendEmail(
        { to: "a@example.edu", subject: "s", text: "t", html: "h", purpose: "otp" },
        { provider: alwaysTimeoutProvider, quotaStore: createInMemoryQuotaStore(0), now }
      )
    ).rejects.toThrow(/timed out/i);
    expect(alwaysTimeoutSendMail).toHaveBeenCalledTimes(2); // Initial + 1 retry
  });

  it("never attempts delivery to reserved email domains and logs skipped (reserved domain)", async () => {
    const reserved = [
      "aarav.nair@students.example.com",
      "user@example.com",
      "user@example.org",
      "user@example.net",
      "demo@college.test",
      "bad@domain.invalid",
      "qa@portal.example",
    ];
    for (const addr of reserved) {
      expect(isReservedEmailDomain(addr)).toBe(true);
    }
    expect(isReservedEmailDomain("student@gmail.com")).toBe(false);
    expect(isReservedEmailDomain("student@college.edu")).toBe(false);

    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    const mockProvider = { name: "gmail" as const, send: vi.fn() };
    const quotaStore = createInMemoryQuotaStore(0);

    try {
      for (const addr of reserved) {
        const res = await sendEmail(
          { to: addr, subject: "OTP", text: "Code", html: "<p>Code</p>", purpose: "otp" },
          { provider: mockProvider, quotaStore }
        );
        expect(res.delivered).toBe(false);
        expect(res.skippedReason).toBe("reserved_domain");
      }
      expect(mockProvider.send).not.toHaveBeenCalled();
      expect(quotaStore.records).toHaveLength(0);
      expect(infoSpy).toHaveBeenCalledWith(expect.stringContaining("skipped (reserved domain)"));
    } finally {
      infoSpy.mockRestore();
    }
  });
});
