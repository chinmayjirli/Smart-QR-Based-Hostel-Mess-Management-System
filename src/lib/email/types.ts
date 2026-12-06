export type EmailPurpose = "otp" | "notification" | "test";

export type EmailDriver = "gmail" | "console";

export interface SendEmailInput {
  to: string;
  subject: string;
  text: string;
  html: string;
  purpose: EmailPurpose;
}

export interface SendEmailResult {
  delivered: boolean;
  provider: EmailDriver;
  skippedReason?: string;
}

export interface EmailProvider {
  readonly name: EmailDriver;
  send(input: SendEmailInput): Promise<void>;
}
