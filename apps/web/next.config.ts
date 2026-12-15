import type { NextConfig } from "next";

const config: NextConfig = {
  reactCompiler: true,
  devIndicators: false,
  typedRoutes: true,
  agentRules: false,
  experimental: {
    agentUpgrade: false,
    // The React Compiler runs in Turbopack's loader pool; threads share one process instead of one each.
    turbopackPluginRuntimeStrategy: "workerThreads",
  },
};

export default config;
