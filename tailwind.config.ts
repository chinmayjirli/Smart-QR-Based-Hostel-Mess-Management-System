import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        // MessMate Stitch Design System Tokens
        "messmate-red": "#D92F40",
        charcoal: "#18181B",
        "light-primary": "#B50E2B",
        "light-on-primary": "#FFFFFF",
        "light-primary-container": "#D92F40",
        "light-on-primary-container": "#FFFFFF",
        "light-primary-soft": "#FEF2F2",
        "light-on-primary-soft": "#991B1B",
        "light-secondary": "#27272A",
        "light-on-secondary": "#FFFFFF",
        "light-secondary-container": "#F4F4F5",
        "light-on-secondary-container": "#18181B",
        "light-surface": "#FFFFFF",
        "light-surface-subtle": "#F8F9FA",
        "light-surface-container-low": "#F4F4F5",
        "light-surface-container": "#ECEEF1",
        "light-on-surface": "#18181B",
        "light-on-surface-variant": "#52525B",
        "light-outline": "#D4D4D8",
        "light-outline-variant": "#E4E4E7",
        "light-success": "#15803D",
        "light-on-success": "#FFFFFF",
        "light-success-container": "#DCFCE7",
        "light-on-success-container": "#14532D",
        "light-warning": "#B45309",
        "light-on-warning": "#FFFFFF",
        "light-warning-container": "#FEF3C7",
        "light-on-warning-container": "#78350F",
        "light-error": "#B91C1C",
        "light-on-error": "#FFFFFF",
        "light-error-container": "#FEE2E2",
        "light-on-error-container": "#7F1D1D",
      },
      fontFamily: {
        sans: ["var(--font-body)", "system-ui", "sans-serif"],
        display: ["var(--font-display)", "system-ui", "sans-serif"],
        headline: ["var(--font-display)", "system-ui", "sans-serif"],
        body: ["var(--font-body)", "system-ui", "sans-serif"],
        label: ["var(--font-body)", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "monospace"],
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) + 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
    },
  },
  plugins: [],
};

export default config;
