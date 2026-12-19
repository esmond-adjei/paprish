import { contextBridge, ipcRenderer } from "electron";

const arg = process.argv.find((a) => a.startsWith("--paprish-api="));
if (arg)
  contextBridge.exposeInMainWorld("paprish", {
    api: arg.slice("--paprish-api=".length),
    desktop: true,
    platform: process.platform,
    titleBar: (color: string, symbolColor: string) =>
      ipcRenderer.send("title-bar", { color, symbolColor }),
    onUpdateReady: (done: (version: string) => void) =>
      ipcRenderer.on("update-ready", (_e, version: string) => done(version)),
    restartToUpdate: () => ipcRenderer.send("update-restart"),
  });
