import type { NextConfig } from "next";

const config: NextConfig = {
  // The desktop build runs server.js under Electron; `next start` needs the default output.
  // Its install folder is read-only, so there is nowhere to cache optimised images.
  ...(process.env.PAPRISH_STANDALONE === "1" && {
    output: "standalone",
    images: { unoptimized: true },
  }),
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
