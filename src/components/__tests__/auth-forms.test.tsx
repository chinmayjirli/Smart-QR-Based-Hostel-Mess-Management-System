import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/register",
}));

import RegisterPage from "@/app/register/page";

describe("RegisterPage validation", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ plans: [] }),
      }))
    );
  });

  it("shows validation errors when emails do not match or consent is missing", async () => {
    render(<RegisterPage />);
    await waitFor(() => expect(fetch).toHaveBeenCalled());

    fireEvent.change(screen.getByLabelText(/Full Name/i), { target: { value: "Riya Verma" } });
    fireEvent.change(screen.getByLabelText(/College USN/i), { target: { value: "1MS23CS009" } });
    fireEvent.change(screen.getByLabelText(/Hostel Room Number/i), { target: { value: "A-101" } });
    fireEvent.change(screen.getByLabelText(/^Phone Number/i), { target: { value: "9876543210" } });
    fireEvent.change(screen.getByLabelText(/^Your Email Address$/i), {
      target: { value: "riya@example.com" },
    });
    fireEvent.change(screen.getByLabelText(/Re-enter Email Address/i), {
      target: { value: "different@example.com" },
    });
    fireEvent.change(screen.getByLabelText(/^Password/i), {
      target: { value: "StrongPass123" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Register & Send Email OTP/i }));

    await waitFor(() => {
      expect(screen.getByText(/Email addresses do not match/i)).toBeInTheDocument();
      expect(screen.getByText(/must accept the personal data consent/i)).toBeInTheDocument();
    });
  });
});
