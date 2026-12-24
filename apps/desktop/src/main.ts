import { randomBytes } from "node:crypto";
import { createWriteStream, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import {
  app,
  BrowserWindow,
  crashReporter,
  dialog,
  ipcMain,
  nativeTheme,
  type Session,
  screen,
  session,
  shell,
} from "electron";
import { Child } from "./children.ts";
import { apiEnv, type Launch, origin, webEnv } from "./env.ts";
import { addPaper, pdfPaths } from "./files.ts";
import { errorPage, type Look, loadingPage, QUIT, RETRY, STATUS_ID } from "./pages.ts";
import { freePorts } from "./ports.ts";
import { closeWindows } from "./quit.ts";
import { Restarts } from "./restart.ts";
import { savedLoginPath } from "./shellPath.ts";
import { apiCommand, type Command, webCommand } from "./start.ts";
import { BAR, barColors, frame } from "./titleBar.ts";
import { checkForUpdates } from "./updates.ts";
import { place, readBounds, writeBounds } from "./windowState.ts";

const ROOT = resolve(__dirname, "../../..");
const READY_TIMEOUT = 180_000;
const resources = app.isPackaged ? process.resourcesPath : undefined;

// Must match the installer shortcut's id, or a pinned taskbar icon and the open window show as two.
if (process.platform === "win32") app.setAppUserModelId("app.paprish.desktop");
if (process.env.PAPRISH_DESKTOP_DATA)
  app.setPath("userData", resolve(process.env.PAPRISH_DESKTOP_DATA));
else if (!app.isPackaged) app.setPath("userData", join(app.getPath("appData"), "Paprish Dev"));
const dataDir = app.getPath("userData");

mkdirSync(join(dataDir, "logs"), { recursive: true });
const log = createWriteStream(join(dataDir, "logs", "desktop.log"), { flags: "a" });
const lookFile = join(dataDir, "look.json");

function windowColor(): string {
  return readLook()?.color ?? (nativeTheme.shouldUseDarkColors ? "#18181b" : "#f4f4f5");
}

function readLook(): Look | undefined {
  try {
    return barColors(JSON.parse(readFileSync(lookFile, "utf8")));
  } catch {
    return undefined;
  }
}

let launch: Launch | undefined;
let main: BrowserWindow | undefined;
let status: BrowserWindow | undefined;
let quitting = false;
let stopped = false;
let failed = false;
const timers = new Set<NodeJS.Timeout>();
const pending = pdfPaths(process.argv.slice(1), process.cwd());

const api = new Child("api", log, async () => {
  if (!launch) throw new Error("not started");
  const res = await fetch(`${origin(launch.apiPort)}/shutdown`, {
    method: "POST",
    headers: { "X-Paprish-Token": launch.token },
    signal: AbortSignal.timeout(2000),
  });
  if (!res.ok) throw new Error(`shutdown: ${res.status}`);
});
const web = new Child("web", log);
const children = [api, web];
const budgets = new Map([
  [api, new Restarts()],
  [web, new Restarts()],
]);

function spawnSupervised(child: Child, command: () => Command, env: () => NodeJS.ProcessEnv): void {
  const budget = budgets.get(child) as Restarts;
  budget.started();
  child.start(command(), env(), (code) => {
    if (quitting || failed) return;
    log.write(`[desktop] ${child.name} exited with ${code}\n`);
    const delay = budget.next();
    if (delay === null) return fail(child);
    const timer = setTimeout(() => {
      timers.delete(timer);
      if (!quitting && !failed) spawnSupervised(child, command, env);
    }, delay);
    timers.add(timer);
  });
}

function cancelRestarts(): void {
  for (const t of timers) clearTimeout(t);
  timers.clear();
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
    await new Promise((r) => setTimeout(r, 50));
  }
  return false;
}

const SPLASH = { width: 360, height: 300 };
const PROBLEM = { width: 520, height: 400 };

function showStatus(url: string, size = SPLASH): void {
  if (!status || status.isDestroyed()) {
    status = new BrowserWindow({
      ...size,
      frame: false,
      resizable: false,
      maximizable: false,
      center: true,
      show: false,
      title: "Paprish",
      backgroundColor: windowColor(),
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    const shown = status;
    shown.once("ready-to-show", () => shown.show());
    shown.on("closed", () => {
      status = undefined;
      if (!main) app.quit();
    });
  } else {
    status.setBounds({ ...status.getBounds(), ...size });
    status.center();
  }
  void status.loadURL(url);
}

function say(text: string): void {
  void status?.webContents
    .executeJavaScript(
      `document.getElementById(${JSON.stringify(STATUS_ID)}).textContent = ${JSON.stringify(text)}`,
    )
    .catch(() => {});
}

function fail(child: Child): void {
  failed = true;
  cancelRestarts();
  void Promise.all(children.map((c) => c.stop()));
  showStatus(
    errorPage(
      child.name === "api" ? "the API is not running" : "the web app is not running",
      child.tail,
      readLook(),
    ),
    PROBLEM,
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

const paperUrl = (l: Launch, id?: string) =>
  `${origin(l.webPort)}${id ? `/p/${encodeURIComponent(id)}` : ""}`;

/** Adds the PDFs waiting to be opened; gives the last one's paper id, and each refused file with the reason. */
async function addPending(l: Launch): Promise<{ paper?: string; refused: string[] }> {
  let paper: string | undefined;
  const refused: string[] = [];
  for (const file of pending.splice(0)) {
    try {
      paper = await addPaper(origin(l.apiPort), l.token, file);
    } catch (err) {
      refused.push(`${basename(file)}: ${err instanceof Error ? err.message : err}`);
      log.write(`[desktop] couldn't add ${file}: ${err}\n`);
    }
  }
  return { ...(paper && { paper }), refused };
}

function tellRefused(refused: string[]): void {
  const win = main;
  if (!win || quitting || !refused.length) return;
  const show = () =>
    void dialog.showMessageBox(win, {
      type: "warning",
      message: refused.length === 1 ? "This PDF couldn't be added" : "These PDFs couldn't be added",
      detail: refused.join("\n"),
    });
  if (win.isVisible()) show();
  else win.once("show", show);
}

async function openPending(): Promise<void> {
  const l = launch;
  if (!l || !main || !pending.length) return;
  const { paper, refused } = await addPending(l);
  if (launch !== l) return;
  if (paper && main) void main.loadURL(paperUrl(l, paper));
  tellRefused(refused);
}

function openMain(l: Launch, paper?: string): void {
  const file = join(dataDir, "window.json");
  const saved = readBounds(file);
  const areas = [screen.getPrimaryDisplay(), ...screen.getAllDisplays()].map((d) => d.workArea);
  const { maximized, ...bounds } = place(saved, areas);
  const win = new BrowserWindow({
    ...bounds,
    ...frame(process.platform),
    // Without a colour the window shows through to the desktop whenever the page isn't drawn.
    backgroundColor: windowColor(),
    show: false,
    title: "Paprish",
    webPreferences: {
      preload: join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      additionalArguments: [
        `--paprish-api=${origin(l.apiPort)}`,
        `--paprish-version=${app.getVersion()}`,
      ],
    },
  });
  main = win;
  const save = () => {
    if (win.isDestroyed()) return;
    writeBounds(file, { ...win.getNormalBounds(), maximized: win.isMaximized() });
  };
  win.on("close", save);
  win.on("closed", () => {
    if (main === win) main = undefined;
  });
  const reloads = new Restarts();
  reloads.started();
  win.webContents.on("render-process-gone", (_e, gone) => {
    log.write(`[desktop] page ${gone.reason} (exit ${gone.exitCode})\n`);
    if (gone.reason === "clean-exit" || win.isDestroyed()) return;
    const wait = reloads.next();
    if (wait === null) {
      showStatus(errorPage("the window kept crashing", [gone.reason], readLook()), PROBLEM);
      win.destroy();
      return;
    }
    setTimeout(() => {
      if (win.isDestroyed()) return;
      reloads.started();
      win.webContents.reload();
    }, wait);
  });
  win.on("unresponsive", () => log.write("[desktop] page stopped responding\n"));
  win.on("responsive", () => log.write("[desktop] page responding again\n"));
  win.once("ready-to-show", () => {
    // maximize() shows the window, so it waits until the page is drawn.
    if (maximized) win.maximize();
    win.show();
    status?.destroy();
  });
  void win.loadURL(paperUrl(l, paper));
}

async function start(): Promise<void> {
  failed = false;
  cancelRestarts();
  for (const b of budgets.values()) b.reset();
  showStatus(loadingPage(readLook()));
  const [apiPort, webPort] = (await freePorts(2)) as [number, number];
  const l: Launch = {
    base: process.env,
    path: await savedLoginPath(join(dataDir, "path.txt")),
    dataDir,
    databaseUrl: process.env.PAPRISH_DESKTOP_DATABASE_URL,
    token: randomBytes(32).toString("hex"),
    apiPort,
    webPort,
    parentPid: process.pid,
  };
  if (quitting) return;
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
    () => webCommand(ROOT, webPort, join(__dirname, "web.cjs"), resources),
    () => webEnv(l),
  );
  const ready = await Promise.all([
    waitUntil(() => answers(`${origin(apiPort)}/healthz`, { "X-Paprish-Token": l.token })).then(
      (ok) => {
        if (ok) say("Opening your library");
        return ok;
      },
    ),
    waitUntil(() => answers(origin(webPort))),
  ]);
  if (failed || quitting || launch !== l) return;
  if (!ready.every(Boolean)) return fail(ready[0] ? web : api);
  const { paper, refused } = await addPending(l);
  if (failed || quitting || launch !== l) return;
  openMain(l, paper);
  tellRefused(refused);
  void openPending();
}

async function retry(): Promise<void> {
  failed = true;
  cancelRestarts();
  await Promise.all(children.map((c) => c.stop()));
  await start();
}

ipcMain.handle("choose-folder", async (event, start: unknown) => {
  if (!main || event.sender !== main.webContents) return null;
  const chosen = await dialog.showOpenDialog(main, {
    properties: ["openDirectory"],
    ...(typeof start === "string" && start && { defaultPath: start }),
  });
  return chosen.canceled ? null : (chosen.filePaths[0] ?? null);
});

ipcMain.on("title-bar", (event, given: unknown) => {
  const colors = barColors(given);
  if (!colors || !main || event.sender !== main.webContents) return;
  writeFileSync(lookFile, JSON.stringify(colors));
  main.setBackgroundColor(colors.color);
  if (process.platform !== "darwin") main.setTitleBarOverlay({ ...colors, height: BAR });
});

app.on("child-process-gone", (_e, gone) => {
  if (gone.reason !== "clean-exit")
    log.write(`[desktop] ${gone.type} process ${gone.reason} (exit ${gone.exitCode})\n`);
});

app.on("web-contents-created", (_e, contents) => {
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  contents.on("will-navigate", (event, url) => {
    if (launch && originOf(url) === origin(launch.webPort)) return;
    event.preventDefault();
    if (url === RETRY && contents === status?.webContents) void retry();
    else if (url === QUIT && contents === status?.webContents) app.quit();
    else if (/^https?:/.test(url)) void shell.openExternal(url);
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
  if (stopped) return;
  // Also holds back a second quit, such as Squirrel's when a Mac update restarts the app.
  event.preventDefault();
  if (quitting) return;
  quitting = true;
  cancelRestarts();
  void closeWindows(BrowserWindow.getAllWindows())
    .then(() => Promise.all(children.map((c) => c.stop())))
    .finally(() => {
      stopped = true;
      app.quit();
    });
});
app.on("window-all-closed", () => app.quit());
app.on("open-file", (event, path) => {
  event.preventDefault();
  pending.push(...pdfPaths([path], "/"));
  void openPending();
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", (_e, argv, cwd) => {
    const win = main ?? status;
    if (win?.isMinimized()) win.restore();
    win?.focus();
    pending.push(...pdfPaths(argv.slice(1), cwd));
    void openPending();
  });
  // Dumps stay on this machine, in Crashpad/, for reading after a crash.
  crashReporter.start({ uploadToServer: false });
  void app.whenReady().then(() => {
    void start();
    checkForUpdates(log, () => main);
  });
}
