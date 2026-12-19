import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import type { NextConfig } from "next";

const version =
  process.env.PAPRISH_VERSION ??
  (
    JSON.parse(readFileSync(new URL("../desktop/package.json", import.meta.url), "utf8")) as {
      version: string;
    }
  ).version;

function commit(): string {
  try {
    return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim();
  } catch {
    return process.env.GITHUB_SHA?.slice(0, 7) ?? "";
  }
}

const config: NextConfig = {
  env: { NEXT_PUBLIC_APP_VERSION: version, NEXT_PUBLIC_APP_COMMIT: commit() },
  // The desktop build runs server.js under Electron; `next start` needs the default output.
  // Its install folder is read-only, so there is nowhere to cache optimised images.
  ...(process.env.PAPRISH_STANDALONE === "1" && {
    output: "standalone",
    images: { unoptimized: true },
  }),
  // The desktop app's dev server builds apart, since Next refuses a second dev server on one folder.
  ...(process.env.PAPRISH_NEXT_DIST && { distDir: process.env.PAPRISH_NEXT_DIST }),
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
