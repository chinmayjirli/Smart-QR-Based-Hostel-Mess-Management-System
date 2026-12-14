import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";
import {
  buildCspHeader,
  buildPwaHeadersConfig,
  buildSecurityHeadersConfig,
} from "@/lib/security/headers";

describe("PWA Phase 1 — Manifest, Icons, Service Worker & Headers", () => {
  it("exposes a valid crimson MessMate web manifest with PNG and maskable icons", () => {
    const data = manifest();
    expect(data.name).toBe("MessMate — Hostel Mess Management");
    expect(data.short_name).toBe("MessMate");
    expect(data.theme_color).toBe("#D92F40");
    expect(data.background_color).toBe("#F8F9FA");
    expect(data.display).toBe("standalone");
    expect(data.start_url).toBe("/");
    expect(data.scope).toBe("/");

    const icons = data.icons ?? [];
    expect(icons.some((i) => i.src === "/icons/icon-192.png" && i.type === "image/png")).toBe(
      true
    );
    expect(icons.some((i) => i.src === "/icons/icon-512.png" && i.type === "image/png")).toBe(
      true
    );
    expect(
      icons.some(
        (i) => i.src === "/icons/icon-maskable-512.png" && i.purpose === "maskable"
      )
    ).toBe(true);

    for (const icon of icons) {
      const filePath = path.join(process.cwd(), "public", icon.src.replace(/^\//, ""));
      expect(fs.existsSync(filePath)).toBe(true);
      expect(fs.statSync(filePath).size).toBeGreaterThan(100);
    }

    const appleTouch = path.join(process.cwd(), "public", "icons", "apple-touch-icon.png");
    expect(fs.existsSync(appleTouch)).toBe(true);
    expect(fs.statSync(appleTouch).size).toBeGreaterThan(100);
  });

  it("configures strict headers for /sw.js and /manifest.webmanifest without weakening /admin/scanner camera policy", () => {
    const csp = buildCspHeader(true);
    expect(csp).toContain("manifest-src 'self'");
    expect(csp).toContain("worker-src 'self' blob:");

    const pwaConfigs = buildPwaHeadersConfig(true);
    const swEntry = pwaConfigs.find((c) => c.source === "/sw.js");
    expect(swEntry).toBeDefined();
    expect(
      swEntry?.headers.find((h) => h.key === "Cache-Control")?.value
    ).toBe("no-cache, no-store, must-revalidate");
    expect(swEntry?.headers.find((h) => h.key === "Service-Worker-Allowed")?.value).toBe("/");

    const manifestEntry = pwaConfigs.find((c) => c.source === "/manifest.webmanifest");
    expect(manifestEntry).toBeDefined();

    const securityConfigs = buildSecurityHeadersConfig(true);
    const scannerEntry = securityConfigs.find((c) => c.source === "/admin/scanner");
    expect(
      scannerEntry?.headers.find((h) => h.key === "Permissions-Policy")?.value
    ).toContain("camera=(self)");
  });

  it("enforces versioned static cache, 24h menu-only retention, and fail-closed /api/* exclusion in public/sw.js", () => {
    const swPath = path.join(process.cwd(), "public", "sw.js");
    expect(fs.existsSync(swPath)).toBe(true);
    const swSource = fs.readFileSync(swPath, "utf8");

    expect(swSource).toContain('const STATIC_CACHE = "messmate-static-v1"');
    expect(swSource).toContain('const MENU_DATA_CACHE = "messmate-menu-snapshot-v1"');
    expect(swSource).toContain("const MENU_RETENTION_MS = 24 * 60 * 60 * 1000");
    expect(swSource).toContain('const MENU_CACHE_PATH = "/api/public/menu-cache"');
    expect(swSource).toContain('if (url.pathname.startsWith("/api/"))');
    expect(swSource).toContain("CLEAR_USER_CACHE");
  });
});
