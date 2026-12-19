import { join } from "node:path";

export interface Command {
  cmd: string;
  args: string[];
  cwd: string;
  env?: Record<string, string>;
  /** Run `cmd` as a script in an Electron utility process instead of spawning it. */
  fork?: boolean;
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
    // -I: no PYTHON* variables, user site-packages or cwd; -B: the install folder is read-only.
    args: ["-I", "-B", "-X", "utf8", "-m", ...uvicorn(port)],
    cwd: python,
  };
}

/**
 * Development: `next dev`, or `next start` on an existing build when PAPRISH_DESKTOP_WEB=start.
 * Packaged: the standalone server in a utility process. Both go through `wrapper`, which exits with the app.
 */
export function webCommand(
  root: string,
  port: number,
  wrapper: string,
  resources?: string,
  mode = process.env.PAPRISH_DESKTOP_WEB,
): Command {
  if (resources) {
    const web = join(resources, "web", "apps", "web");
    return { cmd: wrapper, args: [join(web, "server.js")], cwd: web, fork: true };
  }
  const web = join(root, "apps", "web");
  return {
    cmd: "node",
    args: [
      wrapper,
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
