import React from "react";
import { redirect } from "next/navigation";
import { getRouteGuardRedirect, type RouteGuardUser } from "@/lib/auth/route-guard";
import { getAuthenticatedSession } from "@/lib/auth/session";

export async function getOptionalCurrentUser(): Promise<RouteGuardUser | null> {
  try {
    const auth = await getAuthenticatedSession();
    if (!auth) return null;
    return {
      role: auth.user.role,
      approvalStatus: auth.user.studentProfile?.approvalStatus ?? null,
    };
  } catch {
    return null;
  }
}

export async function enforceRouteAccess(pathname: string): Promise<RouteGuardUser | null> {
  const user = await getOptionalCurrentUser();
  const target = getRouteGuardRedirect(pathname, user);
  if (target) {
    redirect(target);
  }
  return user;
}

export function makeGuardedLayout(pathname: string) {
  return async function GuardedLayout({ children }: { children: React.ReactNode }) {
    await enforceRouteAccess(pathname);
    return children;
  };
}
