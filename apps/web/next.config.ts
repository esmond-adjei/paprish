import type { NextConfig } from "next";

const config: NextConfig = {
  reactCompiler: true,
  devIndicators: false,
  typedRoutes: true,
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default config;
