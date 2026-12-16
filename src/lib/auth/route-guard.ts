import { ApprovalStatus, Role } from "@prisma/client";

export interface RouteGuardUser {
  role: Role;
  approvalStatus?: ApprovalStatus | null;
}

const STUDENT_AUTH_ENTRY_ROUTES = new Set(["/login", "/register", "/reset-password"]);
const ADMIN_LOGIN_ROUTE = "/admin/login";
const STUDENT_APPROVED_PREFIXES = [
  "/dashboard",
  "/menu",
  "/meals",
  "/qr",
  "/guests",
  "/notifications",
  "/complaints",
  "/settings",
];

function normalizePath(pathname: string): string {
  const withoutQuery = pathname.split("?")[0] ?? "/";
  if (withoutQuery.length > 1 && withoutQuery.endsWith("/")) {
    return withoutQuery.slice(0, -1);
  }
  return withoutQuery || "/";
}

function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function resolveUserHomeRoute(user: RouteGuardUser | null): string {
  if (!user) return "/login";
  if (user.role === Role.ADMIN) return "/admin";
  if (user.approvalStatus === ApprovalStatus.APPROVED) return "/dashboard";
  return "/pending";
}

export function getRouteGuardRedirect(
  rawPathname: string,
  user: RouteGuardUser | null
): string | null {
  const pathname = normalizePath(rawPathname);

  // Public routes (welcome & offline cache)
  if (pathname === "/" || matchesPrefix(pathname, "/menu-offline")) {
    return null;
  }

  // Admin portal login page: allow signed-out users and non-admin sessions (to switch accounts)
  // while redirecting already-authenticated admins straight to /admin.
  if (pathname === ADMIN_LOGIN_ROUTE) {
    if (user?.role === Role.ADMIN) return "/admin";
    return null;
  }

  // Student/general auth entry pages (/login, /register, /reset-password)
  if (STUDENT_AUTH_ENTRY_ROUTES.has(pathname)) {
    return user ? resolveUserHomeRoute(user) : null;
  }

  // Protected pending/notice screen (/pending)
  if (matchesPrefix(pathname, "/pending")) {
    if (!user) return "/login";
    if (user.role === Role.ADMIN) return "/admin";
    if (user.approvalStatus === ApprovalStatus.APPROVED) return "/dashboard";
    return null;
  }

  // Protected approved student routes
  if (STUDENT_APPROVED_PREFIXES.some((prefix) => matchesPrefix(pathname, prefix))) {
    if (!user) return "/login";
    if (user.role === Role.ADMIN) return "/admin";
    if (user.approvalStatus !== ApprovalStatus.APPROVED) return "/pending";
    return null;
  }

  // Protected admin routes (/admin and /admin/* except /admin/login handled above)
  if (matchesPrefix(pathname, "/admin")) {
    if (!user) return ADMIN_LOGIN_ROUTE;
    if (user.role !== Role.ADMIN) return resolveUserHomeRoute(user);
    return null;
  }

  return null;
}
