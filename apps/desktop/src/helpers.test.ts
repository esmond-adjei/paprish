import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { describe, expect, it } from "vitest";
import { apiEnv, type Launch, webEnv } from "./env.ts";
import { exitWithParent } from "./parent.ts";
import { freePort, freePorts } from "./ports.ts";
import { restartDelay } from "./restart.ts";
import { parsePath } from "./shellPath.ts";
import { apiCommand, webCommand } from "./start.ts";
import { BAR, barColors, frame } from "./titleBar.ts";

const launch: Launch = {
  base: { HOME: "/home/a", PATH: "/usr/bin", PYTHONPATH: "/opt/ros/lib" },
  path: "/home/a/.local/bin:/usr/bin",
  dataDir: "/data",
  token: "t0k",
  apiPort: 4101,
  webPort: 4102,
  parentPid: 77,
};

describe("ports", () => {
  it("hands out a port that can be bound", async () => {
    const port = await freePort();
    const server = createServer();
    await new Promise<void>((done) => server.listen(port, "127.0.0.1", done));
    server.close();
  });

  it("never hands out the same port twice in one call", async () => {
    const ports = await freePorts(3);
    expect(new Set(ports).size).toBe(3);
  });
});

describe("login-shell PATH", () => {
  it("takes the PATH between the markers and ignores rc-file noise", () => {
    const out = "Welcome!\nnvm loaded\n__PAPRISH_PATH__/a/bin:/usr/bin__PAPRISH_PATH__motd";
    expect(parsePath(out)).toBe("/a/bin:/usr/bin");
  });

  it("gives nothing when a marker is missing or the PATH is empty", () => {
    expect(parsePath("__PAPRISH_PATH__/a/bin")).toBeUndefined();
    expect(parsePath("__PAPRISH_PATH____PAPRISH_PATH__")).toBeUndefined();
  });
});

describe("environment", () => {
  it("gives the API the desktop contract", () => {
    const env = apiEnv(launch);
    expect(env).toMatchObject({
      PAPRISH_MODE: "local",
      PAPRISH_DATA_DIR: "/data",
      PAPRISH_DATABASE_URL: "sqlite+aiosqlite:////data/paprish.db",
      PAPRISH_TOKEN: "t0k",
      PAPRISH_CORS_ORIGINS: '["http://127.0.0.1:4102"]',
      PATH: "/home/a/.local/bin:/usr/bin",
      HOME: "/home/a",
      PAPRISH_PARENT_PID: "77",
    });
    expect(env.PYTHONPATH).toBeUndefined();
  });

  it("lets a database URL override the SQLite file", () => {
    expect(apiEnv({ ...launch, databaseUrl: "postgresql://x/y" }).PAPRISH_DATABASE_URL).toBe(
      "postgresql://x/y",
    );
  });

  it("points the web app at the API and keeps the token out of it", () => {
    const env = webEnv(launch);
    expect(env).toMatchObject({
      NEXT_PUBLIC_API_URL: "http://127.0.0.1:4101",
      PORT: "4102",
      HOSTNAME: "127.0.0.1",
      PAPRISH_PARENT_PID: "77",
    });
    expect(Object.values(env)).not.toContain("t0k");
  });
});

describe("restart policy", () => {
  it("restarts three times with growing waits, then gives up", () => {
    const delays = [0, 1, 2, 3].map(restartDelay);
    expect(delays.slice(0, 3)).toEqual([...delays.slice(0, 3)].sort((a, b) => (a ?? 0) - (b ?? 0)));
    expect(delays.slice(0, 3).every((d) => d !== null && d > 0)).toBe(true);
    expect(delays[3]).toBeNull();
  });
});

describe("title bar", () => {
  it("takes only hex colours from the page", () => {
    expect(barColors({ color: "#ffffff", symbolColor: "#000000" })).toEqual({
      color: "#ffffff",
      symbolColor: "#000000",
    });
    expect(barColors({ color: "red; x", symbolColor: "#000000" })).toBeUndefined();
    expect(barColors("nope")).toBeUndefined();
  });

  it("keeps the macOS traffic lights and puts the other systems' buttons over the bar", () => {
    expect(frame("darwin").titleBarStyle).toBe("hiddenInset");
    expect(frame("linux")).toMatchObject({
      titleBarStyle: "hidden",
      titleBarOverlay: { height: BAR },
    });
  });
});

describe("packaged app", () => {
  it("runs the API on the bundled Python", () => {
    expect(apiCommand("/repo", 4101, "/res", "linux").cmd).toBe("/res/python/bin/python3");
    expect(apiCommand("/repo", 4101, "/res", "win32").cmd).toBe("/res/python/python.exe");
    expect(apiCommand("/repo", 4101, "/res").args.slice(0, 3)).toEqual([
      "-m",
      "uvicorn",
      "paprish_api.main:app",
    ]);
  });

  it("runs the web server under Electron's Node through the wrapper", () => {
    const cmd = webCommand("/repo", 4102, {
      resources: "/res",
      node: "/app/paprish",
      wrapper: "/w.cjs",
    });
    expect(cmd).toMatchObject({
      cmd: "/app/paprish",
      args: ["/w.cjs", "/res/web/apps/web/server.js"],
      env: { ELECTRON_RUN_AS_NODE: "1" },
    });
  });

  it("exits once the process that started it is gone", async () => {
    const parent = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"]);
    const gone = new Promise<void>((done) => exitWithParent(parent.pid ?? 0, 10, done));
    parent.kill("SIGKILL");
    await gone;
  });
});
