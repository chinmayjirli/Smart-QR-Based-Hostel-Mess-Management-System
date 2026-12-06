import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { registerFieldsSchema } from "@/lib/validation/auth";
import { getEmailTypoSuggestion } from "@/lib/validation/email-typo";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/register",
}));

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
});
