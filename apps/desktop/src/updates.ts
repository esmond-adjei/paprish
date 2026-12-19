import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Writable } from "node:stream";
import { app, type BrowserWindow, ipcMain, shell } from "electron";
import { autoUpdater } from "electron-updater";

const RELEASES = "https://github.com/esmond-adjei/paprish/releases";

/** `ready`: downloaded, and a restart installs it; otherwise the release page has it. */
export interface Update {
  version: string;
  ready: boolean;
}

let latest: Update | undefined;

/** Installs on its own only where electron-updater checks the download's signature: signed macOS and Windows builds. */
function installsItself(): boolean {
  if (process.platform === "linux") return false;
  try {
    const meta = JSON.parse(readFileSync(join(app.getAppPath(), "package.json"), "utf8"));
    return meta.updates === "auto";
  } catch {
    return false;
  }
}

/** Checks GitHub Releases once per start and tells the window about a newer version. */
export function checkForUpdates(log: Writable, window: () => BrowserWindow | undefined): void {
  const fromWindow = (sender: Electron.WebContents) => sender === window()?.webContents;
  ipcMain.handle("update", (event) => (fromWindow(event.sender) ? (latest ?? null) : null));
  ipcMain.on("update-apply", (event) => {
    if (!fromWindow(event.sender) || !latest) return;
    if (latest.ready) autoUpdater.quitAndInstall();
    else void shell.openExternal(`${RELEASES}/tag/v${latest.version}`);
  });
  if (!app.isPackaged || process.env.PAPRISH_NO_UPDATES) return;
  const auto = installsItself();
  autoUpdater.logger = {
    info: (m: unknown) => log.write(`[updates] ${m}\n`),
    warn: (m: unknown) => log.write(`[updates] ${m}\n`),
    error: (m: unknown) => log.write(`[updates] ${m}\n`),
    debug: () => {},
  };
  autoUpdater.autoDownload = auto;
  autoUpdater.autoInstallOnAppQuit = auto;
  const tell = (update: Update) => {
    latest = update;
    window()?.webContents.send("update", update);
  };
  if (auto) autoUpdater.on("update-downloaded", ({ version }) => tell({ version, ready: true }));
  else autoUpdater.on("update-available", ({ version }) => tell({ version, ready: false }));
  autoUpdater.checkForUpdates().catch((err: unknown) => log.write(`[updates] ${err}\n`));
}
