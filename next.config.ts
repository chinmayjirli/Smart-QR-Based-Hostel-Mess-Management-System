import type { NextConfig } from "next";
import { buildSecurityHeadersConfig } from "./src/lib/security/headers";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  images: {
    unoptimized: true,
  },
  async headers() {
    return buildSecurityHeadersConfig(process.env.NODE_ENV === "production");
  },
};

export default nextConfig;
