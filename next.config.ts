import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    proxyClientMaxBodySize: "40mb",
  },
  transpilePackages: ["@react-pdf/renderer"],
  outputFileTracingExcludes: {
    "*": ["public/templates/**", "scripts/**"],
  },
  images: {
    // Avoid /_next/image 400s for local assets (esp. AVIF) on some hosts
    unoptimized: true,
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
