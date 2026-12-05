import type { Metadata, Viewport } from "next";
import React from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "MessMate — Hostel Mess Management Portal",
  description:
    "Responsive PWA for college hostel mess registration, menu viewing, meal cancellation, and rotating QR meal passes.",
  manifest: "/manifest.webmanifest",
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
        {children}
      </body>
    </html>
  );
}
