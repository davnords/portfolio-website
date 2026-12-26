import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The pages are static: files of public/ that they read while building are not needed in the server bundle,
  // which the host limits to 250 MB.
  outputFileTracingExcludes: { "*": ["./public/**/*"] },
};

export default nextConfig;
