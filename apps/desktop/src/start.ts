import { join } from "node:path";

export interface Command {
  cmd: string;
  args: string[];
  cwd: string;
  env?: Record<string, string>;
}

const uvicorn = (port: number) => [
  "uvicorn",
  "paprish_api.main:app",
  "--host",
  "127.0.0.1",
  "--port",
  String(port),
  "--timeout-graceful-shutdown",
  "3",
];

/** The repo's venv in development; the bundled Python when `resources` is the packaged app's resources folder. */
export function apiCommand(
  root: string,
  port: number,
  resources?: string,
  platform = process.platform,
): Command {
  if (!resources) return { cmd: "uv", args: ["run", ...uvicorn(port)], cwd: root };
  const python = join(resources, "python");
  return {
    cmd: platform === "win32" ? join(python, "python.exe") : join(python, "bin", "python3"),
    args: ["-m", ...uvicorn(port)],
    cwd: python,
    // The install folder is read-only, and user site-packages must not shadow the bundled ones.
    env: { PYTHONDONTWRITEBYTECODE: "1", PYTHONNOUSERSITE: "1", PYTHONUTF8: "1" },
  };
}

/**
 * Development: `next dev`, or `next start` on an existing build when PAPRISH_DESKTOP_WEB=start.
 * Packaged: the standalone server under Electron's own Node, through `wrapper`, which exits with the app.
 */
export function webCommand(
  root: string,
  port: number,
  packaged?: { resources: string; node: string; wrapper: string },
  mode = process.env.PAPRISH_DESKTOP_WEB,
): Command {
  if (packaged) {
    const web = join(packaged.resources, "web", "apps", "web");
    return {
      cmd: packaged.node,
      args: [packaged.wrapper, join(web, "server.js")],
      cwd: web,
      env: { ELECTRON_RUN_AS_NODE: "1" },
    };
  }
  const web = join(root, "apps", "web");
  return {
    cmd: "node",
    args: [
      join(web, "node_modules", "next", "dist", "bin", "next"),
      mode === "start" ? "start" : "dev",
      "-H",
      "127.0.0.1",
      "-p",
      String(port),
    ],
    cwd: web,
  };
}
