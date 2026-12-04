import fs from "node:fs/promises";

export interface SendEmailInput {
  toEmail: string;
  toName?: string;
  subject: string;
  htmlContent: string;
  textContent: string;
}

export interface SendEmailResult {
  delivered: boolean;
  provider: "brevo" | "dev-noop";
}

export interface EmailProvider {
  sendEmail(input: SendEmailInput): Promise<SendEmailResult>;
}

export const brevoEmailProvider: EmailProvider = {
  async sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
    const apiKey = process.env.BREVO_API_KEY;
    const senderEmail = process.env.BREVO_SENDER_EMAIL ?? "noreply@example.edu";
    const senderName = process.env.BREVO_SENDER_NAME ?? "Hostel Mess Portal";

    if (!apiKey || apiKey.startsWith("replace-with-")) {
      if (process.env.NODE_ENV === "production") {
        throw new Error("BREVO_API_KEY is not configured in production.");
      }
      console.info(
        `[DEV EMAIL - NO BREVO_API_KEY] To: ${input.toEmail} | Subject: ${input.subject} | ${input.textContent}`
      );
      const capturePath = process.env.E2E_OTP_CAPTURE_FILE;
      if (capturePath) {
        await fs.appendFile(
          capturePath,
          JSON.stringify({
            toEmail: input.toEmail,
            subject: input.subject,
            textContent: input.textContent,
          }) + "\n",
          "utf8"
        );
      }
      return { delivered: false, provider: "dev-noop" };
    }

    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "api-key": apiKey,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        sender: { email: senderEmail, name: senderName },
        to: [{ email: input.toEmail, name: input.toName ?? input.toEmail }],
        subject: input.subject,
        htmlContent: input.htmlContent,
        textContent: input.textContent,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => "Unknown Brevo error");
      throw new Error(`Brevo email delivery failed (${response.status}): ${errorText}`);
    }

    return { delivered: true, provider: "brevo" };
  },
};
