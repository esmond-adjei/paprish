import type { NextConfig } from "next";

const config: NextConfig = {
  reactCompiler: true,
  devIndicators: false,
  typedRoutes: true,
  agentRules: false,
  experimental: {
    agentUpgrade: false,
    // Threads save the dev server memory, but now and then hand a React file to the CSS loader, which fails a build.
    turbopackPluginRuntimeStrategy:
      process.env.NODE_ENV === "development" ? "workerThreads" : "childProcesses",
  },
};

export default config;
