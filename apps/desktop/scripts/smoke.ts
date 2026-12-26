// Starts the packaged app on an empty data folder and passes once its window has loaded the library.
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const release = resolve(import.meta.dirname, "../release");
const APPS: Record<string, string> = {
  linux: "linux-unpacked/paprish",
  win32: "win-unpacked/Paprish.exe",
  darwin: `mac-${process.arch}/Paprish.app/Contents/MacOS/Paprish`,
};
const data = mkdtempSync(join(tmpdir(), "paprish-smoke-"));
const log = () => {
  try {
    return readFileSync(join(data, "logs", "desktop.log"), "utf8");
  } catch {
    return "";
  }
};

const app = spawn(
  join(release, APPS[process.platform] ?? ""),
  process.platform === "linux" ? ["--no-sandbox"] : [],
  {
    env: { ...process.env, PAPRISH_DESKTOP_DATA: data, PAPRISH_NO_UPDATES: "1" },
    stdio: "inherit",
  },
);
let ended = false;
app.on("exit", () => {
  ended = true;
});
app.on("error", (err) => {
  console.error(err);
  ended = true;
});

let loaded = false;
for (let i = 0; i < 120 && !loaded && !ended; i++) {
  await sleep(1000);
  loaded = /"GET \/papers HTTP\/1\.1" 200/.test(log());
}
app.kill();
console.log(loaded ? "the app opened its library" : `the app did not open its library\n${log()}`);
process.exit(loaded ? 0 : 1);
