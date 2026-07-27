import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Pins the workspace root to this project directory (self-referencing,
  // not a hardcoded path) so Turbopack doesn't infer the wrong root when
  // a stray lockfile exists in a parent folder.
  turbopack: {
    root: __dirname,
  },
};

export default nextConfig;
