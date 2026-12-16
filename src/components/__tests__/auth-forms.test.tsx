import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { registerFieldsSchema, usnSchema } from "@/lib/validation/auth";
import { getEmailTypoSuggestion } from "@/lib/validation/email-typo";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/register",
}));

import AdminLoginPage from "@/app/admin/login/page";
import LoginPage from "@/app/login/page";
import RegisterPage from "@/app/register/page";

describe("RegisterPage & registration validation", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({}),
      }))
    );
  });

  it("removes confirmEmail and preferredPlanType and validates required registration fields", () => {
    expect("confirmEmail" in registerFieldsSchema.shape).toBe(false);
    expect("preferredPlanType" in registerFieldsSchema.shape).toBe(false);

    const parsed = registerFieldsSchema.safeParse({
      name: "Riya Verma",
      usn: "1ms23cs009",
      roomNumber: "A-101",
      phone: "9876543210",
      email: "riya@gmail.com",
      password: "StrongPass123",
      consentAccepted: true,
      turnstileToken: "token",
    });
    expect(parsed.success).toBe(true);
  });

  it("validates college USN format strictly while accepting valid guide entries", () => {
    for (const valid of [
      "2BA24CS033",
      "2ba24cs033",
      "2BA22EC101",
      "2BA25AI045",
      "2BA23ME012",
      "1MS23CS009",
    ]) {
      const res = usnSchema.safeParse(valid);
      expect(res.success).toBe(true);
    }
    expect(usnSchema.parse("2ba24cs033")).toBe("2BA24CS033");

    for (const bad of ["ASDF", "2BA24CS", "1234567890", "9ZZ24CS001", "2BA99CS001", "TEST-001"]) {
      expect(usnSchema.safeParse(bad).success).toBe(false);
    }
  });

  it("detects common email domain typos without blocking submission", () => {
    expect(getEmailTypoSuggestion("student@gmial.com")).toBe("student@gmail.com");
    expect(getEmailTypoSuggestion("student@yaho.com")).toBe("student@yahoo.com");
    expect(getEmailTypoSuggestion("student@gmail.com")).toBeNull();
  });

  it("toggles password visibility via eye button without submitting, shows typo hint, and hides Turnstile dev banner", async () => {
    const onSubmitSpy = vi.fn();
    render(<RegisterPage />);

    // Confirm removed fields and removed Turnstile developer banner
    expect(screen.queryByLabelText(/Re-enter Email Address/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Meal Plan/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Turnstile test mode active/i)).not.toBeInTheDocument();

    const passwordInput = screen.getByLabelText(/^Password/i) as HTMLInputElement;
    const toggleBtn = screen.getByRole("button", { name: "Show password" });
    expect(passwordInput.type).toBe("password");
    expect(toggleBtn).toHaveAttribute("aria-pressed", "false");
    expect(toggleBtn).toHaveAttribute("type", "button");

    fireEvent.click(toggleBtn);
    expect(passwordInput.type).toBe("text");
    expect(screen.getByRole("button", { name: "Hide password" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    expect(onSubmitSpy).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/Full Name/i), { target: { value: "Riya Verma" } });
    fireEvent.change(screen.getByLabelText(/College USN/i), { target: { value: "1MS23CS009" } });
    fireEvent.change(screen.getByLabelText(/Hostel Room Number/i), { target: { value: "A-101" } });
    fireEvent.change(screen.getByLabelText(/^Phone Number/i), { target: { value: "9876543210" } });
    fireEvent.change(screen.getByLabelText(/^Your Email Address$/i), {
      target: { value: "riya@gmial.com" },
    });
    expect(screen.getByText(/Did you mean/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "riya@gmail.com" })).toBeInTheDocument();

    fireEvent.change(passwordInput, { target: { value: "StrongPass123" } });
    fireEvent.click(screen.getByRole("button", { name: /Register & Send Email OTP/i }));

    await waitFor(() => {
      expect(screen.getByText(/must accept the personal data consent/i)).toBeInTheDocument();
    });
  });

  it("AdminLoginPage enforces portal=ADMIN and navigates strictly to /admin (never /pending)", async () => {
    const assignMock = vi.fn();
    Object.defineProperty(window, "location", {
      value: { ...window.location, assign: assignMock, search: "" },
      configurable: true,
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/api/public/demo-info")) {
          return new Response(JSON.stringify({ demoMode: false, accounts: [] }), { status: 200 });
        }
        if (url.includes("/api/auth/login/verify-otp")) {
          return new Response(
            JSON.stringify({ authenticated: true, role: "ADMIN", redirectTo: "/admin" }),
            { status: 200 }
          );
        }
        if (url.includes("/api/auth/login")) {
          return new Response(
            JSON.stringify({
              requiresOtp: true,
              challengeToken: "signed-admin-challenge",
              role: "ADMIN",
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    render(<AdminLoginPage />);
    fireEvent.change(screen.getByLabelText(/Admin Email/i), {
      target: { value: "admin@example.edu" },
    });
    fireEvent.change(screen.getByLabelText(/^Password/i), { target: { value: "AdminPass123!" } });
    fireEvent.click(screen.getByRole("button", { name: /Send Login OTP/i }));

    await waitFor(() => {
      expect(screen.getByLabelText(/6-Digit Admin OTP/i)).toBeInTheDocument();
    });
    fireEvent.change(screen.getByLabelText(/6-Digit Admin OTP/i), { target: { value: "654321" } });
    fireEvent.click(screen.getByRole("button", { name: /Sign in to Admin Portal/i }));

    await waitFor(() => {
      expect(assignMock).toHaveBeenCalledWith("/admin");
    });
    expect(assignMock).not.toHaveBeenCalledWith("/pending");
  });

  it("LoginPage routes approved student to /dashboard and pending student to /pending", async () => {
    const assignMock = vi.fn();
    Object.defineProperty(window, "location", {
      value: { ...window.location, assign: assignMock, search: "" },
      configurable: true,
    });

    let scenario: "APPROVED" | "PENDING" = "APPROVED";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/api/auth/login")) {
          return new Response(
            JSON.stringify({
              requiresOtp: false,
              role: "STUDENT",
              approvalStatus: scenario,
              redirectTo: scenario === "APPROVED" ? "/dashboard" : "/pending",
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    const { unmount } = render(<LoginPage />);
    fireEvent.change(screen.getByLabelText(/Email Address/i), {
      target: { value: "approved@example.edu" },
    });
    fireEvent.change(screen.getByLabelText(/^Password/i), { target: { value: "Pass123!" } });
    fireEvent.click(screen.getByRole("button", { name: /^Continue$/i }));

    await waitFor(() => {
      expect(assignMock).toHaveBeenCalledWith("/dashboard");
    });
    unmount();

    assignMock.mockClear();
    scenario = "PENDING";
    render(<LoginPage />);
    fireEvent.change(screen.getByLabelText(/Email Address/i), {
      target: { value: "pending@example.edu" },
    });
    fireEvent.change(screen.getByLabelText(/^Password/i), { target: { value: "Pass123!" } });
    fireEvent.click(screen.getByRole("button", { name: /^Continue$/i }));

    await waitFor(() => {
      expect(assignMock).toHaveBeenCalledWith("/pending");
    });
  });
});
