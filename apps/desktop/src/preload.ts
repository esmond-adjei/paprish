import { contextBridge, ipcRenderer } from "electron";

type Update = { version: string; ready: boolean };

const given = (name: string) =>
  process.argv.find((a) => a.startsWith(`--paprish-${name}=`))?.slice(`--paprish-${name}=`.length);
const arg = given("api");
if (arg)
  contextBridge.exposeInMainWorld("paprish", {
    api: arg,
    version: given("version"),
    /** The folder the reader picks in the system's dialog, or null if they cancel. */
    chooseFolder: (start?: string): Promise<string | null> =>
      ipcRenderer.invoke("choose-folder", start),
    desktop: true,
    platform: process.platform,
    titleBar: (color: string, symbolColor: string) =>
      ipcRenderer.send("title-bar", { color, symbolColor }),
    /** Calls `done` with a newer version, now if one is already known; returns a function that stops listening. */
    onUpdate: (done: (update: Update) => void) => {
      const listener = (_e: unknown, update: Update) => done(update);
      ipcRenderer.on("update", listener);
      void ipcRenderer.invoke("update").then((update: Update | null) => update && done(update));
      return () => ipcRenderer.removeListener("update", listener);
    },
    /** Restarts into a downloaded update, or opens its release page. */
    applyUpdate: () => ipcRenderer.send("update-apply"),
  });
