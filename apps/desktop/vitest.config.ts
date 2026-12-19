import { readFileSync } from "node:fs";
import { defineConfig } from "vitest/config";

export default defineConfig({
  define: { __ICON__: JSON.stringify(readFileSync("../web/src/app/icon.svg", "utf8")) },
  test: { environment: "node", include: ["src/**/*.test.ts"] },
});
