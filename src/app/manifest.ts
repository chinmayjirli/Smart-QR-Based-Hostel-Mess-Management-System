import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "College Hostel Mess Portal",
    short_name: "Mess Portal",
    description:
      "Student & Admin portal for hostel mess registration, daily menus, meal cancellations, and QR meal passes.",
    start_url: "/",
    display: "standalone",
    background_color: "#f7f9fb",
    theme_color: "#1d855f",
    orientation: "portrait-primary",
    icons: [
      {
        src: "/icons/icon-192.svg",
        sizes: "192x192",
        type: "image/svg+xml",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.svg",
        sizes: "512x512",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  };
}
