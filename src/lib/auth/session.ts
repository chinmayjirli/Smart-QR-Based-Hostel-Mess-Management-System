import { Role } from "@prisma/client";
import { cookies } from "next/headers";
import { getSessionSecret } from "@/lib/env";
import { ForbiddenError, UnauthorizedError } from "@/lib/errors";
import { hmacSha256Hex, timingSafeEqualStr } from "@/lib/security/crypto";
import { userRepository } from "@/repositories/user.repository";

export const SESSION_COOKIE_NAME = "mess_session";
export const TRUSTED_DEVICE_COOKIE_NAME = "mess_trusted_device";
export const STUDENT_SESSION_TTL_SECONDS = 12 * 60 * 60; // 12 hours
export const ADMIN_SESSION_TTL_SECONDS = 2 * 60 * 60; // 2 hours
export const TRUSTED_DEVICE_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
export const ADMIN_REENTRY_WINDOW_MS = 10 * 60 * 1000; // 10 minutes

export interface SessionPayload {
  userId: string;
  role: Role;
  sessionVersion: number;
  issuedAt: number;
  expiresAt: number;
  lastPasswordVerifiedAt: number;
}

function encodeSignedToken<T extends object>(payload: T): string {
  const json = JSON.stringify(payload);
  const bodyB64 = Buffer.from(json, "utf8").toString("base64url");
  const sig = hmacSha256Hex(bodyB64, getSessionSecret());
  return `${bodyB64}.${sig}`;
}

function decodeSignedToken<T>(token: string): T | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [bodyB64, sig] = parts;
  if (!bodyB64 || !sig) return null;
  const expectedSig = hmacSha256Hex(bodyB64, getSessionSecret());
  if (!timingSafeEqualStr(sig, expectedSig)) return null;

  try {
    const json = Buffer.from(bodyB64, "base64url").toString("utf8");
    return JSON.parse(json) as T;
  } catch {
    return null;
  }
}

export function createSessionToken(input: {
  userId: string;
  role: Role;
  sessionVersion: number;
  now?: Date;
  extendUntilMs?: number;
}): { token: string; payload: SessionPayload; maxAgeSeconds: number } {
  const nowMs = (input.now ?? new Date()).getTime();
  const ttlSeconds =
    input.role === Role.ADMIN ? ADMIN_SESSION_TTL_SECONDS : STUDENT_SESSION_TTL_SECONDS;
  const baseExpiry = nowMs + ttlSeconds * 1000;
  const expiresAt = input.extendUntilMs ? Math.max(baseExpiry, input.extendUntilMs) : baseExpiry;

  const payload: SessionPayload = {
    userId: input.userId,
    role: input.role,
    sessionVersion: input.sessionVersion,
    issuedAt: nowMs,
    expiresAt,
    lastPasswordVerifiedAt: nowMs,
  };

  return {
    token: encodeSignedToken(payload),
    payload,
    maxAgeSeconds: Math.max(60, Math.ceil((expiresAt - nowMs) / 1000)),
  };
}

export function verifySessionToken(token: string, now: Date = new Date()): SessionPayload | null {
  const payload = decodeSignedToken<SessionPayload>(token);
  if (!payload) return null;
  if (!payload.userId || !payload.role || typeof payload.expiresAt !== "number") return null;
  if (payload.expiresAt <= now.getTime()) return null;
  return payload;
}

export function createLoginChallengeToken(input: {
  userId: string;
  email: string;
  role: Role;
  portal?: "ADMIN" | "STUDENT";
  now?: Date;
}): string {
  const nowMs = (input.now ?? new Date()).getTime();
  return encodeSignedToken({
    kind: "login_challenge",
    userId: input.userId,
    email: input.email,
    role: input.role,
    ...(input.portal ? { portal: input.portal } : {}),
    expiresAt: nowMs + 10 * 60 * 1000,
  });
}

export function verifyLoginChallengeToken(
  token: string,
  now: Date = new Date()
): { userId: string; email: string; role: Role; portal?: "ADMIN" | "STUDENT" } | null {
  const payload = decodeSignedToken<{
    kind?: string;
    userId?: string;
    email?: string;
    role?: Role;
    portal?: "ADMIN" | "STUDENT";
    expiresAt?: number;
  }>(token);
  if (!payload || payload.kind !== "login_challenge") return null;
  if (!payload.userId || !payload.email || !payload.role || !payload.expiresAt) return null;
  if (payload.expiresAt <= now.getTime()) return null;
  return {
    userId: payload.userId,
    email: payload.email,
    role: payload.role,
    portal: payload.portal,
  };
}

export function createRegistrationCorrectionToken(input: {
  userId: string;
  profileId: string;
  now?: Date;
}): string {
  const nowMs = (input.now ?? new Date()).getTime();
  return encodeSignedToken({
    kind: "reg_correction",
    userId: input.userId,
    profileId: input.profileId,
    expiresAt: nowMs + 15 * 60 * 1000,
  });
}

export function verifyRegistrationCorrectionToken(
  token: string,
  now: Date = new Date()
): { userId: string; profileId: string } | null {
  const payload = decodeSignedToken<{
    kind?: string;
    userId?: string;
    profileId?: string;
    expiresAt?: number;
  }>(token);
  if (!payload || payload.kind !== "reg_correction") return null;
  if (!payload.userId || !payload.profileId || !payload.expiresAt) return null;
  if (payload.expiresAt <= now.getTime()) return null;
  return { userId: payload.userId, profileId: payload.profileId };
}

export async function setSessionCookie(token: string, maxAgeSeconds: number): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: maxAgeSeconds,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
}

export async function setTrustedDeviceCookie(rawToken: string): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(TRUSTED_DEVICE_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: TRUSTED_DEVICE_TTL_SECONDS,
  });
}

export async function getTrustedDeviceCookie(): Promise<string | null> {
  const cookieStore = await cookies();
  return cookieStore.get(TRUSTED_DEVICE_COOKIE_NAME)?.value ?? null;
}

export async function getAuthenticatedSession(): Promise<{
  session: SessionPayload;
  user: NonNullable<Awaited<ReturnType<typeof userRepository.findById>>>;
} | null> {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!rawToken) return null;

  const session = verifySessionToken(rawToken);
  if (!session) return null;

  const user = await userRepository.findById(session.userId);
  if (!user || !user.isActive || user.sessionVersion !== session.sessionVersion) {
    return null;
  }

  return { session, user };
}

export async function requireAuth(requiredRole?: Role) {
  const auth = await getAuthenticatedSession();
  if (!auth) {
    throw new UnauthorizedError("Please log in to continue.");
  }
  if (requiredRole && auth.user.role !== requiredRole) {
    throw new ForbiddenError("You do not have access to this resource.");
  }
  return auth;
}
