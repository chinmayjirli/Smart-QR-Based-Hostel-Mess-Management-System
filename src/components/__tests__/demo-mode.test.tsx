import React from "react";
import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DemoModeBanner } from "@/components/layout/demo-mode-banner";

describe("DEMO_MODE UI gating components", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("never renders DemoModeBanner when active=true or active=false or NODE_ENV=production", () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = "test";
    const { rerender } = render(<DemoModeBanner active={true} />);
    expect(screen.queryByTestId("demo-mode-banner")).toBeNull();

    rerender(<DemoModeBanner active={false} />);
    expect(screen.queryByTestId("demo-mode-banner")).toBeNull();

    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    rerender(<DemoModeBanner active={true} />);
    expect(screen.queryByTestId("demo-mode-banner")).toBeNull();
  });
});
