import type { NextConfig } from "next";

const config: NextConfig = {
  reactCompiler: true,
  typedRoutes: true,
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default config;
