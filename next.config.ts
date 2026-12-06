import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every page is per-user and reads the session cookie, so nothing is prerendered.
  devIndicators: false,
  // A deploy builds into a second folder and swaps it in, so the running site keeps its files
  // until the moment it restarts.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  poweredByHeader: false,
  // Sent with every response: the site may not be shown inside another site's frame, browsers
  // must not guess file types, other sites are not told which page a visitor came from, and
  // once seen over https the site is only ever loaded over https.
  headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
        ],
      },
    ];
  },
  serverExternalPackages: ["better-sqlite3"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
