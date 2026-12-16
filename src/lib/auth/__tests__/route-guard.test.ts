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

  it("redirects signed-in users away from student auth pages and keeps /admin/login accessible for role switching", () => {
    for (const authPath of ["/login", "/register", "/reset-password"]) {
      expect(getRouteGuardRedirect(authPath, null)).toBeNull();
      expect(getRouteGuardRedirect(authPath, pendingStudent)).toBe("/pending");
      expect(getRouteGuardRedirect(authPath, rejectedStudent)).toBe("/pending");
      expect(getRouteGuardRedirect(authPath, suspendedStudent)).toBe("/pending");
      expect(getRouteGuardRedirect(authPath, approvedStudent)).toBe("/dashboard");
      expect(getRouteGuardRedirect(authPath, adminUser)).toBe("/admin");
    }

    // /admin/login must allow signed-out users AND signed-in students (never redirecting a student clicking Admin Login to /pending)
    expect(getRouteGuardRedirect("/admin/login", null)).toBeNull();
    expect(getRouteGuardRedirect("/admin/login", pendingStudent)).toBeNull();
    expect(getRouteGuardRedirect("/admin/login", rejectedStudent)).toBeNull();
    expect(getRouteGuardRedirect("/admin/login", suspendedStudent)).toBeNull();
    expect(getRouteGuardRedirect("/admin/login", approvedStudent)).toBeNull();
    expect(getRouteGuardRedirect("/admin/login", adminUser)).toBe("/admin");
  });

  it("redirects signed-out or expired visitors opening protected routes to the matching login page", () => {
    for (const protectedPath of ["/pending", "/dashboard", "/meals", "/qr", "/settings"]) {
      expect(getRouteGuardRedirect(protectedPath, null)).toBe("/login");
    }
    for (const adminPath of ["/admin", "/admin/scanner", "/admin/students"]) {
      expect(getRouteGuardRedirect(adminPath, null)).toBe("/admin/login");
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
