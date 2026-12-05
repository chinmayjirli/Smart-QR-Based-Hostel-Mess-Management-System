import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppShell } from "@/components/layout/app-shell";

describe("AppShell component", () => {
  it("renders title, navigation links, and IST footer", () => {
    render(
      <AppShell navLinks={[{ href: "/login", label: "Login" }]}>
        <div>Test Body</div>
      </AppShell>
    );

    expect(screen.getByText("MessMate")).toBeInTheDocument();
    expect(screen.getByText("Hostel Mess Management")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Login" })).toHaveAttribute("href", "/login");
    expect(screen.getByText("Test Body")).toBeInTheDocument();
  });
});
