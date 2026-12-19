import { join } from "node:path";

export interface Command {
  cmd: string;
  args: string[];
  cwd: string;
}

/** Development: the repo's venv. Packaging adds a bundled-Python variant here. */
export function apiCommand(root: string, port: number): Command {
  return {
    cmd: "uv",
    args: [
      "run",
      "uvicorn",
      "paprish_api.main:app",
      "--host",
      "127.0.0.1",
      "--port",
      String(port),
      "--timeout-graceful-shutdown",
      "3",
    ],
    cwd: root,
  };
}

/** Development: `next dev`, or `next start` on an existing build when PAPRISH_DESKTOP_WEB=start. */
export function webCommand(
  root: string,
  port: number,
  mode = process.env.PAPRISH_DESKTOP_WEB,
): Command {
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
