import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { apiEnv, type Launch, sqliteUrl, webEnv } from "./env.ts";
import { pdfPaths } from "./files.ts";
import { exitWithParent } from "./parent.ts";
import { freePort, freePorts } from "./ports.ts";
import { HEALTHY, Restarts } from "./restart.ts";
import { parsePath, savedLoginPath } from "./shellPath.ts";
import { apiCommand, webCommand } from "./start.ts";
import { BAR, barColors, frame } from "./titleBar.ts";
import { place } from "./windowState.ts";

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

  it("escapes the characters SQLAlchemy would misread in the data path", () => {
    expect(sqliteUrl("/home/a?b/100%")).toBe("sqlite+aiosqlite:////home/a%3Fb/100%25/paprish.db");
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
    const r = new Restarts();
    r.started(0);
    const delays = [1, 2, 3, 4].map((t) => r.next(t));
    expect(delays.slice(0, 3)).toEqual([...delays.slice(0, 3)].sort((a, b) => (a ?? 0) - (b ?? 0)));
    expect(delays.slice(0, 3).every((d) => d !== null && d > 0)).toBe(true);
    expect(delays[3]).toBeNull();
  });

  it("forgives earlier crashes after a healthy run", () => {
    const r = new Restarts();
    r.started(0);
    r.next(1);
    r.next(2);
    r.started(10);
    expect(r.next(10 + HEALTHY)).toBe(new Restarts().next(0));
  });
});

describe("window placement", () => {
  const screen = { x: 0, y: 0, width: 1920, height: 1040 };

  it("keeps a window whose top bar is on screen", () => {
    const b = { x: 100, y: 50, width: 1400, height: 900 };
    expect(place(b, [screen])).toEqual(b);
  });

  it("drops the position when the top bar can't be reached, and shrinks to fit", () => {
    expect(place({ x: 100, y: -500, width: 3000, height: 900 }, [screen])).toEqual({
      width: 1920,
      height: 900,
    });
    expect(place({ x: 1900, y: 50, width: 800, height: 600 }, [screen])).toEqual({
      width: 800,
      height: 600,
    });
  });
});

describe("opening PDFs", () => {
  it("takes PDFs given as paths or file URLs and skips flags and missing files", () => {
    const dir = mkdtempSync(join(tmpdir(), "paprish-open-"));
    const pdf = join(dir, "a b.PDF");
    writeFileSync(pdf, "%PDF");
    expect(
      pdfPaths(["--flag", "a b.PDF", pathToFileURL(pdf).href, "gone.pdf", "notes.txt", "."], dir),
    ).toEqual([pdf, pdf]);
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
    expect(apiCommand("/repo", 4101, "/res").args.slice(0, 7)).toEqual([
      "-I",
      "-B",
      "-X",
      "utf8",
      "-m",
      "uvicorn",
      "paprish_api.main:app",
    ]);
  });

  it("runs the web server in a utility process through the wrapper", () => {
    expect(webCommand("/repo", 4102, "/w.cjs", "/res")).toEqual({
      cmd: "/w.cjs",
      args: ["/res/web/apps/web/server.js"],
      cwd: "/res/web/apps/web",
      fork: true,
    });
    expect(webCommand("/repo", 4102, "/w.cjs").args[0]).toBe("/w.cjs");
  });

  it("exits once the process that started it is gone", async () => {
    const parent = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"]);
    const gone = new Promise<void>((done) => exitWithParent(parent.pid ?? 0, 10, done));
    parent.kill("SIGKILL");
    await gone;
  });
});

describe("the saved login PATH", () => {
  it("waits for the shell only when nothing is saved, and keeps the newest for next time", async () => {
    const file = join(mkdtempSync(join(tmpdir(), "path-")), "path.txt");
    expect(await savedLoginPath(file, async () => "/first")).toBe("/first");
    const later = savedLoginPath(
      file,
      () => new Promise((r) => setTimeout(() => r("/second"), 50)),
    );
    expect(await later).toBe("/first");
    await new Promise((r) => setTimeout(r, 100));
    expect(readFileSync(file, "utf8")).toBe("/second");
  });
});
