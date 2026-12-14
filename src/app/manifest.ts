import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "MessMate — Hostel Mess Management",
    short_name: "MessMate",
    description:
      "Student & Admin portal for hostel mess registration, rotating 14-day menus, meal cancellations, and counter QR passes.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#F8F9FA",
    theme_color: "#D92F40",
    orientation: "any",
    categories: ["education", "food", "utilities"],
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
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
