import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // Release previews are served under /api/preview/<id>/ and rely on the trailing
  // slash so that relative links (style.css, images/…) resolve inside the release.
  skipTrailingSlashRedirect: true,
  serverExternalPackages: ["pg-boss", "yauzl", "@prisma/client", "ssh2", "tar", "playwright-core"],
  experimental: {
    serverActions: { bodySizeLimit: "2mb" },
  },
  // Defence in depth: Caddy sets the same headers in front of the app.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), interest-cohort=()",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
