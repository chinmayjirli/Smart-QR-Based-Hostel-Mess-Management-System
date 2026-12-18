import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  PAGE_BACKGROUNDS,
  resolveAdminPageBackground,
  resolveAppShellBackground,
  resolveStudentPageBackground,
} from "@/lib/ui/page-backgrounds";

describe("MessMate page backgrounds registry", () => {
  it("references existing local WebP food-themed assets for every configured preset", () => {
    const publicDir = path.join(process.cwd(), "public");
    for (const [key, cfg] of Object.entries(PAGE_BACKGROUNDS)) {
      expect(cfg.desktopBg, `${key}.desktopBg`).toMatch(/^\/images\/backgrounds\/[a-z0-9-]+\.webp$/);
      expect(cfg.mobileBg, `${key}.mobileBg`).toMatch(/^\/images\/backgrounds\/[a-z0-9-]+\.webp$/);
      const desktopFile = path.join(publicDir, cfg.desktopBg.replace(/^\//, ""));
      const mobileFile = path.join(publicDir, cfg.mobileBg.replace(/^\//, ""));
      expect(fs.existsSync(desktopFile), `Missing asset: ${desktopFile}`).toBe(true);
      expect(fs.existsSync(mobileFile), `Missing asset: ${mobileFile}`).toBe(true);
    }
  });

  it("maps admin, student, and auth routes to appropriate food/dining presets", () => {
    expect(resolveAppShellBackground("/login").desktopBg).toBe(
      "/images/backgrounds/welcome-dining-hall.webp"
    );
    expect(resolveAppShellBackground("/admin/login").desktopBg).toBe(
      "/images/backgrounds/dining-hall-sunlit.webp"
    );
    expect(resolveAppShellBackground("/reset-password").desktopBg).toBe(
      "/images/backgrounds/copper-katori-sand.webp"
    );

    expect(resolveStudentPageBackground("/dashboard").desktopBg).toBe(
      "/images/backgrounds/dining-hall-sunlit.webp"
    );
    expect(resolveStudentPageBackground("/menu").desktopBg).toBe(
      "/images/backgrounds/veg-thali-spread.webp"
    );
    expect(resolveStudentPageBackground("/meals").desktopBg).toBe(
      "/images/backgrounds/mess-serving-counter.webp"
    );
    expect(resolveStudentPageBackground("/qr").tone).toBe("data");
    expect(resolveStudentPageBackground("/guests").desktopBg).toBe(
      "/images/backgrounds/guest-veg-feast.webp"
    );
    expect(resolveStudentPageBackground("/settings").desktopBg).toBe(
      "/images/backgrounds/quiet-dining-corner.webp"
    );

    expect(resolveAdminPageBackground("/admin").desktopBg).toBe(
      "/images/backgrounds/dining-hall-sunlit.webp"
    );
    expect(resolveAdminPageBackground("/admin/counts").desktopBg).toBe(
      "/images/backgrounds/mess-serving-counter.webp"
    );
    expect(resolveAdminPageBackground("/admin/menu").desktopBg).toBe(
      "/images/backgrounds/veg-thali-spread.webp"
    );
    expect(resolveAdminPageBackground("/admin/ai-helper").desktopBg).toBe(
      "/images/backgrounds/fresh-kitchen-ingredients.webp"
    );
    expect(resolveAdminPageBackground("/admin/students").desktopBg).toBe(
      "/images/backgrounds/campus-courtyard.webp"
    );
    expect(resolveAdminPageBackground("/admin/reports").desktopBg).toBe(
      "/images/backgrounds/minimal-kitchen-counter.webp"
    );
    expect(resolveAdminPageBackground("/admin/scanner").tone).toBe("data");
    expect(resolveAdminPageBackground("/admin/settings").desktopBg).toBe(
      "/images/backgrounds/quiet-dining-corner.webp"
    );
    expect(resolveAppShellBackground(null).desktopBg).toBe(
      "/images/backgrounds/welcome-dining-hall.webp"
    );
    expect(resolveStudentPageBackground(null).desktopBg).toBe(
      "/images/backgrounds/dining-hall-sunlit.webp"
    );
    expect(resolveAdminPageBackground(null).desktopBg).toBe(
      "/images/backgrounds/dining-hall-sunlit.webp"
    );
  });
});
