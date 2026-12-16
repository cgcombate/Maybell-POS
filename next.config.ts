import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The POS is entirely session-driven (Supabase auth cookies, live stock).
  // Disable Cache Components so authenticated routes render dynamically.
  cacheComponents: false,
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
