import { BadRequestError } from "@/lib/errors";

const CLOUDFLARE_TEST_SECRET = "1x0000000000000000000000000000000AA";

export interface TurnstileVerifier {
  verify(token: string, remoteIp?: string | null): Promise<boolean>;
}

export const turnstileVerifier: TurnstileVerifier = {
  async verify(token: string, remoteIp?: string | null): Promise<boolean> {
    if (!token || token.trim().length < 4) {
      return false;
    }

    const secret = process.env.TURNSTILE_SECRET_KEY;
    if (!secret) {
      if (process.env.NODE_ENV === "production") {
        throw new Error("TURNSTILE_SECRET_KEY must be configured in production.");
      }
      return true;
    }

    if (process.env.NODE_ENV !== "production" && secret === CLOUDFLARE_TEST_SECRET) {
      return token.trim().length > 0;
    }

    const formData = new URLSearchParams();
    formData.set("secret", secret);
    formData.set("response", token);
    if (remoteIp) {
      formData.set("remoteip", remoteIp);
    }

    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formData.toString(),
    });

    if (!res.ok) {
      return false;
    }

    const payload = (await res.json()) as { success?: boolean };
    return payload.success === true;
  },
};

export async function assertTurnstileValid(
  token: string,
  remoteIp?: string | null,
  verifier: TurnstileVerifier = turnstileVerifier
): Promise<void> {
  const valid = await verifier.verify(token, remoteIp);
  if (!valid) {
    throw new BadRequestError(
      "Human verification (Turnstile) failed. Please retry.",
      "TURNSTILE_FAILED"
    );
  }
}
