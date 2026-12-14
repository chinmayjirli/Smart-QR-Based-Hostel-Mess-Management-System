import type { NextConfig } from "next";
import { buildPwaHeadersConfig, buildSecurityHeadersConfig } from "./src/lib/security/headers";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  images: {
    unoptimized: true,
  },
  async headers() {
    const isProd = process.env.NODE_ENV === "production";
    return [...buildSecurityHeadersConfig(isProd), ...buildPwaHeadersConfig(isProd)];
  },
};

export default nextConfig;
