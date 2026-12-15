import type { Metadata, Viewport } from "next";
import React from "react";
import { PwaInstallProvider } from "@/components/pwa/pwa-install-provider";
import { PwaServiceWorkerRegister } from "@/components/pwa/sw-register";
import "./globals.css";

export const metadata: Metadata = {
  title: "MessMate — Hostel Mess Management Portal",
  description:
    "Responsive PWA for college hostel mess registration, menu viewing, meal cancellation, and rotating QR meal passes.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "MessMate",
  },
};

export const viewport: Viewport = {
  themeColor: "#D92F40",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-light-surface-subtle font-body text-light-on-surface antialiased">
        <PwaServiceWorkerRegister />
        <PwaInstallProvider>{children}</PwaInstallProvider>
      </body>
    </html>
  );
}
