export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeSubject(subject: string): string {
  return subject.replace(/[\r\n]+/g, " ").trim();
}

export function buildOtpEmail(input: { code: string; validMinutes?: number; appName: string }): {
  subject: string;
  text: string;
  html: string;
} {
  const validMinutes = input.validMinutes ?? 5;
  const appName = input.appName.trim() || "Hostel Mess Portal";
  const subject = sanitizeSubject(`Your ${appName} verification code`);

  const text = [
    appName,
    "",
    `Your 6-digit verification code is: ${input.code}`,
    `This code is valid for ${validMinutes} minutes.`,
    "",
    "If you did not request this, ignore this email.",
  ].join("\n");

  const html = [
    `<p>${escapeHtml(appName)}</p>`,
    `<p>Your 6-digit verification code is: <strong>${escapeHtml(input.code)}</strong></p>`,
    `<p>This code is valid for ${validMinutes} minutes.</p>`,
    `<p>If you did not request this, ignore this email.</p>`,
  ].join("");

  return { subject, text, html };
}

export function buildNotificationEmail(input: { title: string; body: string; appName: string }): {
  subject: string;
  text: string;
  html: string;
} {
  const appName = input.appName.trim() || "Hostel Mess Portal";
  const cleanTitle = sanitizeSubject(input.title) || `${appName} notification`;
  const cleanBody = input.body.trim();

  const text = [
    appName,
    "",
    cleanTitle,
    "",
    cleanBody,
    "",
    "If you did not expect this email, you can ignore it.",
  ].join("\n");

  const html = [
    `<p>${escapeHtml(appName)}</p>`,
    `<p><strong>${escapeHtml(cleanTitle)}</strong></p>`,
    `<p>${escapeHtml(cleanBody)}</p>`,
    `<p>If you did not expect this email, you can ignore it.</p>`,
  ].join("");

  return { subject: cleanTitle, text, html };
}
