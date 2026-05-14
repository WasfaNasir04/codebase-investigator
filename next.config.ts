import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Standalone build copies only the files needed to run the server into
  // .next/standalone. Lets us ship a ~150MB Docker image instead of ~1.5GB.
  output: "standalone",
  experimental: {
    serverActions: { bodySizeLimit: "2mb" },
  },
};

export default nextConfig;
