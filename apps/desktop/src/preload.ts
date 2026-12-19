import { contextBridge } from "electron";

const arg = process.argv.find((a) => a.startsWith("--paprish-api="));
if (arg)
  contextBridge.exposeInMainWorld("paprish", {
    api: arg.slice("--paprish-api=".length),
    desktop: true,
  });
