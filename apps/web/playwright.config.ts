import { defineConfig } from "@playwright/test";

// The benchmark measures a production build on its own port; e2e reuses the dev server.
const prod = process.env.PAPRISH_PROD === "1";
const port = prod ? 3100 : Number(process.env.PAPRISH_WEB_PORT ?? 3000);

export default defineConfig({
  projects: [
    { name: "e2e", testDir: "tests/e2e" },
    { name: "bench", testDir: "tests/bench" },
  ],
  outputDir: ".cache/playwright",
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${port}`,
    channel: "chrome",
    viewport: { width: 1440, height: 900 },
    // Real GPU, so WebGL numbers mean something.
    launchOptions: {
      args: [
        "--enable-gpu",
        "--use-angle=vulkan",
        "--enable-features=Vulkan",
        "--ignore-gpu-blocklist",
      ],
    },
  },
  webServer: {
    command: prod ? `pnpm build && pnpm start --port ${port}` : `pnpm dev --port ${port}`,
    url: `http://localhost:${port}`,
    reuseExistingServer: true,
    timeout: 300_000,
  },
});
