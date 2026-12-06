import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every page is per-user and reads the session cookie, so nothing is prerendered.
  devIndicators: false,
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
