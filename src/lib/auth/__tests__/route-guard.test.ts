import { ApprovalStatus, Role } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { getRouteGuardRedirect, resolveUserHomeRoute } from "@/lib/auth/route-guard";

describe("route-guard rules", () => {
  const pendingStudent = { role: Role.STUDENT, approvalStatus: ApprovalStatus.PENDING };
  const approvedStudent = { role: Role.STUDENT, approvalStatus: ApprovalStatus.APPROVED };
  const rejectedStudent = { role: Role.STUDENT, approvalStatus: ApprovalStatus.REJECTED };
  const suspendedStudent = { role: Role.STUDENT, approvalStatus: ApprovalStatus.SUSPENDED };
  const adminUser = { role: Role.ADMIN, approvalStatus: null };

  it("maps each user state to its authoritative home route", () => {
    expect(resolveUserHomeRoute(null)).toBe("/login");
    expect(resolveUserHomeRoute(pendingStudent)).toBe("/pending");
    expect(resolveUserHomeRoute(rejectedStudent)).toBe("/pending");
    expect(resolveUserHomeRoute(suspendedStudent)).toBe("/pending");
    expect(resolveUserHomeRoute(approvedStudent)).toBe("/dashboard");
    expect(resolveUserHomeRoute(adminUser)).toBe("/admin");
  });

  it("redirects signed-in users away from /login, /register, /reset-password, and /admin/login", () => {
    for (const authPath of ["/login", "/register", "/reset-password", "/admin/login"]) {
      expect(getRouteGuardRedirect(authPath, null)).toBeNull();
      expect(getRouteGuardRedirect(authPath, pendingStudent)).toBe("/pending");
      expect(getRouteGuardRedirect(authPath, rejectedStudent)).toBe("/pending");
      expect(getRouteGuardRedirect(authPath, suspendedStudent)).toBe("/pending");
      expect(getRouteGuardRedirect(authPath, approvedStudent)).toBe("/dashboard");
      expect(getRouteGuardRedirect(authPath, adminUser)).toBe("/admin");
    }
  });

  it("redirects signed-out visitors opening protected routes to /login", () => {
    for (const protectedPath of [
      "/pending",
      "/dashboard",
      "/meals",
      "/qr",
      "/settings",
      "/admin",
      "/admin/scanner",
    ]) {
      expect(getRouteGuardRedirect(protectedPath, null)).toBe("/login");
    }
  });

  it("enforces role and student approval boundaries across routes", () => {
    // Pending/rejected/suspended student may access /pending only, redirected from student & admin routes
    expect(getRouteGuardRedirect("/pending", pendingStudent)).toBeNull();
    expect(getRouteGuardRedirect("/dashboard", pendingStudent)).toBe("/pending");
    expect(getRouteGuardRedirect("/settings", pendingStudent)).toBe("/pending");
    expect(getRouteGuardRedirect("/meals", rejectedStudent)).toBe("/pending");
    expect(getRouteGuardRedirect("/qr", suspendedStudent)).toBe("/pending");
    expect(getRouteGuardRedirect("/admin", pendingStudent)).toBe("/pending");

    // Approved student may access student portal routes, redirected from /pending and /admin*
    expect(getRouteGuardRedirect("/dashboard", approvedStudent)).toBeNull();
    expect(getRouteGuardRedirect("/meals", approvedStudent)).toBeNull();
    expect(getRouteGuardRedirect("/settings", approvedStudent)).toBeNull();
    expect(getRouteGuardRedirect("/pending", approvedStudent)).toBe("/dashboard");
    expect(getRouteGuardRedirect("/admin", approvedStudent)).toBe("/dashboard");
    expect(getRouteGuardRedirect("/admin/students", approvedStudent)).toBe("/dashboard");

    // Admin may access /admin*, redirected from /pending and student routes
    expect(getRouteGuardRedirect("/admin", adminUser)).toBeNull();
    expect(getRouteGuardRedirect("/admin/scanner", adminUser)).toBeNull();
    expect(getRouteGuardRedirect("/pending", adminUser)).toBe("/admin");
    expect(getRouteGuardRedirect("/dashboard", adminUser)).toBe("/admin");
    expect(getRouteGuardRedirect("/settings", adminUser)).toBe("/admin");
  });

  it("keeps public welcome and offline menu routes accessible", () => {
    expect(getRouteGuardRedirect("/", null)).toBeNull();
    expect(getRouteGuardRedirect("/", approvedStudent)).toBeNull();
    expect(getRouteGuardRedirect("/menu-offline", null)).toBeNull();
  });
});
