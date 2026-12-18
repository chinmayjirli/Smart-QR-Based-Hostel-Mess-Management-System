export type BackgroundTone = "welcome" | "auth" | "balanced" | "subtle" | "data";

export interface PageBackgroundConfig {
  desktopBg: string;
  mobileBg: string;
  objectPosition: string;
  tone: BackgroundTone;
}

export const PAGE_BACKGROUNDS = {
  welcome: {
    desktopBg: "/images/backgrounds/welcome-dining-hall.webp",
    mobileBg: "/images/backgrounds/welcome-dining-hall.webp",
    objectPosition: "object-center",
    tone: "welcome",
  },
  login: {
    desktopBg: "/images/backgrounds/welcome-dining-hall.webp",
    mobileBg: "/images/backgrounds/welcome-dining-hall.webp",
    objectPosition: "object-center",
    tone: "auth",
  },
  adminLogin: {
    desktopBg: "/images/backgrounds/dining-hall-sunlit.webp",
    mobileBg: "/images/backgrounds/dining-hall-sunlit.webp",
    objectPosition: "object-center",
    tone: "auth",
  },
  register: {
    desktopBg: "/images/backgrounds/campus-courtyard.webp",
    mobileBg: "/images/backgrounds/campus-courtyard.webp",
    objectPosition: "object-center",
    tone: "auth",
  },
  resetPassword: {
    desktopBg: "/images/backgrounds/copper-katori-sand.webp",
    mobileBg: "/images/backgrounds/copper-katori-sand.webp",
    objectPosition: "object-[65%_center]",
    tone: "auth",
  },
  pending: {
    desktopBg: "/images/backgrounds/campus-courtyard.webp",
    mobileBg: "/images/backgrounds/campus-courtyard.webp",
    objectPosition: "object-center",
    tone: "subtle",
  },
  studentDashboard: {
    desktopBg: "/images/backgrounds/dining-hall-sunlit.webp",
    mobileBg: "/images/backgrounds/dining-hall-sunlit.webp",
    objectPosition: "object-center",
    tone: "balanced",
  },
  studentMenu: {
    desktopBg: "/images/backgrounds/veg-thali-spread.webp",
    mobileBg: "/images/backgrounds/veg-thali-spread.webp",
    objectPosition: "object-center",
    tone: "balanced",
  },
  studentMeals: {
    desktopBg: "/images/backgrounds/mess-serving-counter.webp",
    mobileBg: "/images/backgrounds/mess-serving-counter.webp",
    objectPosition: "object-center",
    tone: "subtle",
  },
  studentQr: {
    desktopBg: "/images/backgrounds/qr-token-table.webp",
    mobileBg: "/images/backgrounds/qr-token-table.webp",
    objectPosition: "object-center",
    tone: "data",
  },
  studentGuests: {
    desktopBg: "/images/backgrounds/guest-veg-feast.webp",
    mobileBg: "/images/backgrounds/guest-veg-feast.webp",
    objectPosition: "object-center",
    tone: "balanced",
  },
  studentSettings: {
    desktopBg: "/images/backgrounds/quiet-dining-corner.webp",
    mobileBg: "/images/backgrounds/quiet-dining-corner.webp",
    objectPosition: "object-[65%_center]",
    tone: "subtle",
  },
  adminDashboard: {
    desktopBg: "/images/backgrounds/dining-hall-sunlit.webp",
    mobileBg: "/images/backgrounds/dining-hall-sunlit.webp",
    objectPosition: "object-center",
    tone: "subtle",
  },
  adminCounts: {
    desktopBg: "/images/backgrounds/mess-serving-counter.webp",
    mobileBg: "/images/backgrounds/mess-serving-counter.webp",
    objectPosition: "object-center",
    tone: "data",
  },
  adminMenu: {
    desktopBg: "/images/backgrounds/veg-thali-spread.webp",
    mobileBg: "/images/backgrounds/veg-thali-spread.webp",
    objectPosition: "object-center",
    tone: "data",
  },
  adminPlanner: {
    desktopBg: "/images/backgrounds/fresh-kitchen-ingredients.webp",
    mobileBg: "/images/backgrounds/fresh-kitchen-ingredients.webp",
    objectPosition: "object-center",
    tone: "data",
  },
  adminStudents: {
    desktopBg: "/images/backgrounds/campus-courtyard.webp",
    mobileBg: "/images/backgrounds/campus-courtyard.webp",
    objectPosition: "object-center",
    tone: "data",
  },
  adminReports: {
    desktopBg: "/images/backgrounds/minimal-kitchen-counter.webp",
    mobileBg: "/images/backgrounds/minimal-kitchen-counter.webp",
    objectPosition: "object-center",
    tone: "data",
  },
  adminScanner: {
    desktopBg: "/images/backgrounds/qr-token-table.webp",
    mobileBg: "/images/backgrounds/qr-token-table.webp",
    objectPosition: "object-center",
    tone: "data",
  },
  adminSettings: {
    desktopBg: "/images/backgrounds/quiet-dining-corner.webp",
    mobileBg: "/images/backgrounds/quiet-dining-corner.webp",
    objectPosition: "object-[65%_center]",
    tone: "data",
  },
} as const satisfies Record<string, PageBackgroundConfig>;

export function resolveAdminPageBackground(
  pathname: string | null | undefined
): PageBackgroundConfig {
  const path = pathname ?? "";
  if (path.startsWith("/admin/counts")) return PAGE_BACKGROUNDS.adminCounts;
  if (path.startsWith("/admin/menu")) return PAGE_BACKGROUNDS.adminMenu;
  if (path.startsWith("/admin/ai-helper")) return PAGE_BACKGROUNDS.adminPlanner;
  if (path.startsWith("/admin/students")) return PAGE_BACKGROUNDS.adminStudents;
  if (path.startsWith("/admin/reports")) return PAGE_BACKGROUNDS.adminReports;
  if (path.startsWith("/admin/scanner")) return PAGE_BACKGROUNDS.adminScanner;
  if (
    path.startsWith("/admin/settings") ||
    path.startsWith("/admin/refunds") ||
    path.startsWith("/admin/complaints") ||
    path.startsWith("/admin/admins") ||
    path.startsWith("/admin/audit-log")
  ) {
    return PAGE_BACKGROUNDS.adminSettings;
  }
  return PAGE_BACKGROUNDS.adminDashboard;
}

export function resolveStudentPageBackground(
  pathname: string | null | undefined
): PageBackgroundConfig {
  const path = pathname ?? "";
  if (path.startsWith("/menu")) return PAGE_BACKGROUNDS.studentMenu;
  if (path.startsWith("/meals")) return PAGE_BACKGROUNDS.studentMeals;
  if (path.startsWith("/qr")) return PAGE_BACKGROUNDS.studentQr;
  if (path.startsWith("/guests")) return PAGE_BACKGROUNDS.studentGuests;
  if (path.startsWith("/pending")) return PAGE_BACKGROUNDS.pending;
  if (
    path.startsWith("/settings") ||
    path.startsWith("/notifications") ||
    path.startsWith("/complaints")
  ) {
    return PAGE_BACKGROUNDS.studentSettings;
  }
  return PAGE_BACKGROUNDS.studentDashboard;
}

export function resolveAppShellBackground(
  pathname: string | null | undefined
): PageBackgroundConfig {
  const path = pathname ?? "";
  if (path.startsWith("/admin/login")) return PAGE_BACKGROUNDS.adminLogin;
  if (path.startsWith("/login")) return PAGE_BACKGROUNDS.login;
  if (path.startsWith("/reset-password")) return PAGE_BACKGROUNDS.resetPassword;
  if (path.startsWith("/menu-offline")) return PAGE_BACKGROUNDS.studentMenu;
  return PAGE_BACKGROUNDS.welcome;
}
