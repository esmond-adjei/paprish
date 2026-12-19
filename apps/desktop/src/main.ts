import { randomBytes } from "node:crypto";
import { createWriteStream, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { app, BrowserWindow, ipcMain, type Session, screen, session, shell } from "electron";
import { Child } from "./children.ts";
import { apiEnv, type Launch, origin, webEnv } from "./env.ts";
import { errorPage, loadingPage, RETRY } from "./pages.ts";
import { freePorts } from "./ports.ts";
import { restartDelay } from "./restart.ts";
import { loginPath } from "./shellPath.ts";
import { apiCommand, type Command, webCommand } from "./start.ts";
import { BAR, barColors, frame } from "./titleBar.ts";
import { checkForUpdates } from "./updates.ts";
import { readBounds, writeBounds } from "./windowState.ts";

const ROOT = resolve(__dirname, "../../..");
const READY_TIMEOUT = 180_000;
const resources = app.isPackaged ? process.resourcesPath : undefined;

if (process.env.PAPRISH_DESKTOP_DATA)
  app.setPath("userData", resolve(process.env.PAPRISH_DESKTOP_DATA));
else if (!app.isPackaged) app.setPath("userData", join(app.getPath("appData"), "Paprish Dev"));
const dataDir = app.getPath("userData");

mkdirSync(join(dataDir, "logs"), { recursive: true });
const log = createWriteStream(join(dataDir, "logs", "desktop.log"), { flags: "a" });
const api = new Child("api", log);
const web = new Child("web", log);
const children = [api, web];

let launch: Launch | undefined;
let main: BrowserWindow | undefined;
let status: BrowserWindow | undefined;
let quitting = false;
let failed = false;
let attempt = 0;

function spawnSupervised(child: Child, command: () => Command, env: () => NodeJS.ProcessEnv): void {
  child.start(command(), env(), (code) => {
    if (quitting || failed) return;
    log.write(`[desktop] ${child.name} exited with ${code}\n`);
    const delay = restartDelay(attempt++);
    if (delay === null) return fail(child);
    setTimeout(() => !quitting && !failed && spawnSupervised(child, command, env), delay);
  });
}

async function answers(url: string, headers: Record<string, string> = {}): Promise<boolean> {
  try {
    // Long enough for the dev server to compile the first page.
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(60_000) });
    return res.status < 500;
  } catch {
    return false;
  }
}

async function waitUntil(check: () => Promise<boolean>): Promise<boolean> {
  const end = Date.now() + READY_TIMEOUT;
  while (Date.now() < end && !failed && !quitting) {
    if (await check()) return true;
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

function showStatus(url: string): void {
  if (!status || status.isDestroyed()) {
    status = new BrowserWindow({
      width: 560,
      height: 420,
      resizable: false,
      title: "Paprish",
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    status.on("closed", () => {
      status = undefined;
      if (!main) app.quit();
    });
  }
  void status.loadURL(url);
}

function fail(child: Child): void {
  failed = true;
  void Promise.all(children.map((c) => c.stop()));
  showStatus(
    errorPage(
      child.name === "api" ? "the API is not running" : "the web app is not running",
      child.tail,
    ),
  );
  main?.destroy();
  main = undefined;
}

function originOf(url: string): string | undefined {
  try {
    return new URL(url).origin;
  } catch {
    return undefined;
  }
}

function guard(ses: Session, l: Launch): void {
  const apiHost = `127.0.0.1:${l.apiPort}`;
  ses.webRequest.onBeforeSendHeaders(
    { urls: [`http://${apiHost}/*`, `ws://${apiHost}/*`] },
    (details, done) =>
      done({ requestHeaders: { ...details.requestHeaders, "X-Paprish-Token": l.token } }),
  );
  const own = origin(l.webPort);
  const allowed = (permission: string, from: string) =>
    originOf(from) === own &&
    (permission === "media" || permission === "clipboard-sanitized-write");
  ses.setPermissionRequestHandler((_wc, permission, done, details) => {
    const audioOnly =
      permission !== "media" ||
      ("mediaTypes" in details && details.mediaTypes?.every((t) => t === "audio"));
    done(allowed(permission, details.requestingUrl) && Boolean(audioOnly));
  });
  ses.setPermissionCheckHandler((_wc, permission, from) => allowed(permission, from));
}

function openMain(l: Launch): void {
  const file = join(dataDir, "window.json");
  const bounds = readBounds(file);
  const visible = screen
    .getAllDisplays()
    .some(({ workArea: a }) =>
      bounds.x === undefined || bounds.y === undefined
        ? true
        : bounds.x < a.x + a.width &&
          bounds.x + bounds.width > a.x &&
          bounds.y < a.y + a.height &&
          bounds.y + bounds.height > a.y,
    );
  const win = new BrowserWindow({
    ...(visible ? bounds : { width: bounds.width, height: bounds.height }),
    ...frame(process.platform),
    show: false,
    title: "Paprish",
    webPreferences: {
      preload: join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      additionalArguments: [`--paprish-api=${origin(l.apiPort)}`],
    },
  });
  main = win;
  if (bounds.maximized) win.maximize();
  const save = () => {
    if (win.isDestroyed()) return;
    writeBounds(file, { ...win.getNormalBounds(), maximized: win.isMaximized() });
  };
  win.on("close", save);
  win.on("closed", () => {
    if (main === win) main = undefined;
  });
  win.once("ready-to-show", () => {
    win.show();
    status?.destroy();
  });
  void win.loadURL(origin(l.webPort));
}

async function start(): Promise<void> {
  failed = false;
  attempt = 0;
  showStatus(loadingPage());
  const [apiPort, webPort] = (await freePorts(2)) as [number, number];
  const l: Launch = {
    base: process.env,
    path: await loginPath(),
    dataDir,
    databaseUrl: process.env.PAPRISH_DESKTOP_DATABASE_URL,
    token: randomBytes(32).toString("hex"),
    apiPort,
    webPort,
    parentPid: process.pid,
  };
  launch = l;
  guard(session.defaultSession, l);
  log.write(
    `[desktop] starting: api ${origin(apiPort)}, web ${origin(webPort)}, data ${dataDir}\n`,
  );
  spawnSupervised(
    api,
    () => apiCommand(ROOT, apiPort, resources),
    () => apiEnv(l),
  );
  spawnSupervised(
    web,
    () =>
      webCommand(
        ROOT,
        webPort,
        resources
          ? { resources, node: process.execPath, wrapper: join(__dirname, "web.cjs") }
          : undefined,
      ),
    () => webEnv(l),
  );
  const ready = await Promise.all([
    waitUntil(() => answers(`${origin(apiPort)}/healthz`, { "X-Paprish-Token": l.token })),
    waitUntil(() => answers(origin(webPort))),
  ]);
  if (failed || quitting || launch !== l) return;
  if (!ready.every(Boolean)) return fail(ready[0] ? web : api);
  openMain(l);
}

async function retry(): Promise<void> {
  failed = true;
  await Promise.all(children.map((c) => c.stop()));
  await start();
}

ipcMain.on("title-bar", (event, given: unknown) => {
  const colors = barColors(given);
  if (!colors || !main || event.sender !== main.webContents || process.platform === "darwin")
    return;
  main.setTitleBarOverlay({ ...colors, height: BAR });
});

app.on("web-contents-created", (_e, contents) => {
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  contents.on("will-navigate", (event, url) => {
    if (url === RETRY) {
      event.preventDefault();
      void retry();
      return;
    }
    if (launch && originOf(url) === origin(launch.webPort)) return;
    event.preventDefault();
    if (/^https?:/.test(url)) void shell.openExternal(url);
  });
});

function stopAllNow(): void {
  for (const c of children) c.kill();
}

process.on("exit", stopAllNow);
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(sig, () => app.quit());
process.on("uncaughtException", (err) => {
  log.write(`[desktop] crashed: ${err.stack ?? err}\n`);
  stopAllNow();
  process.exit(1);
});

app.on("before-quit", (event) => {
  if (quitting) return;
  quitting = true;
  event.preventDefault();
  void Promise.all(children.map((c) => c.stop())).finally(() => app.quit());
});
app.on("window-all-closed", () => app.quit());

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    const win = main ?? status;
    if (win?.isMinimized()) win.restore();
    win?.focus();
  });
  void app.whenReady().then(() => {
    void start();
    checkForUpdates(log, () => main);
  });
}
