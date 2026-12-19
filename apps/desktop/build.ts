import { readFileSync } from "node:fs";
import { build } from "esbuild";

await build({
  entryPoints: ["src/main.ts", "src/preload.ts", "src/web.ts"],
  outdir: "dist",
  outExtension: { ".js": ".cjs" },
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  external: ["electron"],
  define: { __ICON__: JSON.stringify(readFileSync("../web/src/app/icon.svg", "utf8")) },
  logLevel: "warning",
});
