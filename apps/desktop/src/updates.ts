import type { Writable } from "node:stream";
import { app, type BrowserWindow, ipcMain, Notification } from "electron";
import { autoUpdater } from "electron-updater";

/** Checks GitHub Releases once per start, downloads in the background, and offers a restart when ready. */
export function checkForUpdates(log: Writable, window: () => BrowserWindow | undefined): void {
  if (!app.isPackaged || process.env.PAPRISH_NO_UPDATES) return;
  autoUpdater.logger = {
    info: (m: unknown) => log.write(`[updates] ${m}\n`),
    warn: (m: unknown) => log.write(`[updates] ${m}\n`),
    error: (m: unknown) => log.write(`[updates] ${m}\n`),
    debug: () => {},
  };
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on("update-downloaded", ({ version }) => {
    window()?.webContents.send("update-ready", version);
    if (!Notification.isSupported()) return;
    const note = new Notification({
      title: `Paprish ${version} is ready`,
      body: "Click to restart and update. It also updates the next time you quit.",
    });
    note.on("click", () => autoUpdater.quitAndInstall());
    note.show();
  });
  ipcMain.on("update-restart", (event) => {
    if (event.sender === window()?.webContents) autoUpdater.quitAndInstall();
  });
  autoUpdater.checkForUpdates().catch((err: unknown) => log.write(`[updates] ${err}\n`));
}
