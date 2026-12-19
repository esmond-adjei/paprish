import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests",
  outputDir: ".cache/playwright",
  workers: 1,
  reporter: [["list"]],
  timeout: 300_000,
});
