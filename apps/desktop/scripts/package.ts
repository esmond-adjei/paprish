// Builds the installers for this OS and CPU into apps/desktop/release.
// Usage: node scripts/package.ts [--keep-python: reuse the last staged Python]
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { build, type Configuration } from "electron-builder";

const PYTHON = { release: "20261215", version: "3.14.11" };
const TRIPLES: Record<string, string> = {
  "linux-x64": "x86_64-unknown-linux-gnu",
  "linux-arm64": "aarch64-unknown-linux-gnu",
  "darwin-x64": "x86_64-apple-darwin",
  "darwin-arm64": "aarch64-apple-darwin",
  "win32-x64": "x86_64-pc-windows-msvc",
};

const desktop = resolve(import.meta.dirname, "..");
const root = resolve(desktop, "../..");
const web = join(root, "apps", "web");
const stage = join(desktop, ".stage");
const cache = resolve(process.env.PAPRISH_DESKTOP_CACHE ?? join(desktop, ".cache", "downloads"));
const win = process.platform === "win32";
const env = process.env;

function run(cmd: string, args: string[], cwd = root, extra: Record<string, string> = {}): string {
  return execFileSync(cmd, args, {
    cwd,
    env: { ...env, ...extra },
    stdio: ["ignore", "pipe", "inherit"],
    encoding: "utf8",
    shell: win && cmd === "pnpm",
    maxBuffer: 64 * 1024 * 1024,
  });
}

async function download(name: string, url: string): Promise<string> {
  const file = join(cache, name);
  if (existsSync(file)) return file;
  mkdirSync(cache, { recursive: true });
  console.log(`downloading ${url}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  writeFileSync(`${file}.part`, Buffer.from(await res.arrayBuffer()));
  cpSync(`${file}.part`, file);
  rmSync(`${file}.part`);
  return file;
}

function size(path: string): number {
  const s = statSync(path, { throwIfNoEntry: false });
  if (!s || s.isSymbolicLink()) return 0;
  if (!s.isDirectory()) return s.size;
  return readdirSync(path).reduce((n, f) => n + size(join(path, f)), 0);
}

const mb = (bytes: number) => `${(bytes / 1e6).toFixed(0)} MB`;

function prune(dir: string, names: Set<string>): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (!entry.isDirectory()) continue;
    if (names.has(entry.name)) rmSync(path, { recursive: true, force: true });
    else prune(path, names);
  }
}

async function python(): Promise<void> {
  const triple = TRIPLES[`${process.platform}-${process.arch}`];
  if (!triple) throw new Error(`no bundled Python for ${process.platform}-${process.arch}`);
  const base = `https://github.com/astral-sh/python-build-standalone/releases/download/${PYTHON.release}`;
  const name = `cpython-${PYTHON.version}+${PYTHON.release}-${triple}-install_only_stripped.tar.gz`;
  const archive = await download(name, `${base}/${encodeURIComponent(name)}`);
  const sums = readFileSync(
    await download(`SHA256SUMS-${PYTHON.release}`, `${base}/SHA256SUMS`),
    "utf8",
  );
  const want = sums.split("\n").find((l) => l.endsWith(` ${name}`) || l.endsWith(`*${name}`));
  const got = createHash("sha256").update(readFileSync(archive)).digest("hex");
  if (!want?.startsWith(got)) throw new Error(`checksum mismatch for ${name}`);

  const py = join(stage, "python");
  rmSync(py, { recursive: true, force: true });
  // Windows' own bsdtar: Git's GNU tar, often first on PATH there, reads "C:" as a remote host.
  run(win ? join(env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar", [
    "-xzf",
    archive,
    "-C",
    stage,
  ]);
  const exe = win ? join(py, "python.exe") : join(py, "bin", "python3");

  const reqs = join(stage, "requirements.txt");
  const exported = run("uv", [
    "export",
    "--frozen",
    "--no-dev",
    "--no-editable",
    "--no-hashes",
    "--no-header",
    "--no-annotate",
    "--package",
    "paprish-api",
  ]);
  writeFileSync(reqs, exported);
  run(
    "uv",
    [
      "pip",
      "install",
      "--python",
      exe,
      "--no-deps",
      "--link-mode",
      "copy",
      "--break-system-packages",
      "-r",
      reqs,
    ],
    root,
    {
      PYTHONPATH: "",
    },
  );

  const lib = win
    ? join(py, "Lib")
    : join(py, "lib", `python${PYTHON.version.split(".").slice(0, 2).join(".")}`);
  const site = join(lib, "site-packages");
  for (const dir of ["test", "idlelib", "tkinter", "turtledemo", "ensurepip", "pydoc_data"])
    rmSync(join(lib, dir), { recursive: true, force: true });
  for (const dir of readdirSync(lib))
    if (dir.startsWith("config-")) rmSync(join(lib, dir), { recursive: true });
  for (const dir of readdirSync(site))
    if (/^pip(-|$)/.test(dir)) rmSync(join(site, dir), { recursive: true });
  for (const dir of ["include", "share", "tcl", "libs", "Scripts", join("lib", "pkgconfig")])
    rmSync(join(py, dir), { recursive: true, force: true });
  if (!win) {
    for (const f of readdirSync(join(py, "lib")))
      if (/^(lib)?(tcl|tk|itcl|thread)/i.test(f)) rmSync(join(py, "lib", f), { recursive: true });
    for (const f of readdirSync(join(py, "bin")))
      if (!/^python3(\.\d+)?$/.test(f)) rmSync(join(py, "bin", f), { recursive: true });
  } else {
    for (const f of readdirSync(join(py, "DLLs")))
      if (/^(_tkinter|tcl|tk)/i.test(f)) rmSync(join(py, "DLLs", f));
  }
  prune(py, new Set(["__pycache__", "tests"]));
  // Wheels ship debug symbols; on macOS stripping would break their signatures.
  if (process.platform === "linux")
    run("find", [
      site,
      "-name",
      "*.so*",
      "-type",
      "f",
      "-exec",
      "strip",
      "--strip-unneeded",
      "{}",
      "+",
    ]);
  // Compiled once here, because the installed app folder is read-only and Python would otherwise recompile on every start.
  run(exe, [
    "-I",
    "-m",
    "compileall",
    "-q",
    "-j",
    "0",
    "--invalidation-mode",
    "unchecked-hash",
    py,
  ]);
  run(exe, ["-I", "-c", "import paprish_api.main, uvicorn, aiosqlite"]);
  console.log(`python: ${mb(size(py))}`);
}

function packages(dir: string): [string, string][] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name): [string, string][] =>
    name.startsWith("@")
      ? readdirSync(join(dir, name)).map((sub) => [`${name}/${sub}`, join(dir, name, sub)])
      : name === ".bin"
        ? []
        : [[name, join(dir, name)]],
  );
}

/** Turns pnpm's symlinked store into a plain node_modules tree that every installer format can hold. */
function flatten(store: string, to: string): void {
  const top = new Map<string, string>();
  const nested: [string, string, string][] = [];
  const stores = readdirSync(store).filter((d) => d !== "node_modules");
  for (const [name, path] of packages(join(store, "node_modules")))
    top.set(name, realpathSync(path));
  for (const d of stores)
    for (const [name, path] of packages(join(store, d, "node_modules")))
      if (!lstatSync(path).isSymbolicLink() && !top.has(name)) top.set(name, path);
  for (const d of stores) {
    const all = packages(join(store, d, "node_modules"));
    const self = all.find(([, p]) => !lstatSync(p).isSymbolicLink());
    for (const [name, path] of all) {
      const real = realpathSync(path);
      if (!self || path === self[1] || top.get(name) === real) continue;
      if (top.get(self[0]) !== realpathSync(self[1]))
        throw new Error(`can't place ${name} for ${self[0]}`);
      nested.push([self[0], name, real]);
    }
  }
  for (const [name, path] of top) cpSync(path, join(to, name), { recursive: true });
  for (const [owner, name, path] of nested)
    cpSync(path, join(to, owner, "node_modules", name), { recursive: true });
}

function webApp(): void {
  run("pnpm", ["--filter", "@paprish/web", "build"], root, {
    PAPRISH_STANDALONE: "1",
    NEXT_TELEMETRY_DISABLED: "1",
  });
  const to = join(stage, "web");
  rmSync(to, { recursive: true, force: true });
  const standalone = join(web, ".next", "standalone");
  cpSync(join(standalone, "apps"), join(to, "apps"), {
    recursive: true,
    filter: (src) => !src.startsWith(join(standalone, "apps", "web", "node_modules")),
  });
  flatten(join(standalone, "node_modules", ".pnpm"), join(to, "node_modules"));
  cpSync(join(web, ".next", "static"), join(to, "apps", "web", ".next", "static"), {
    recursive: true,
  });
  cpSync(join(web, "public"), join(to, "apps", "web", "public"), { recursive: true });
  for (const f of readdirSync(join(to, "apps", "web")))
    if (f.startsWith(".env")) rmSync(join(to, "apps", "web", f));
  console.log(`web: ${mb(size(to))}`);
}

function config(): Configuration {
  const signMac = Boolean(env.CSC_LINK);
  const notarize = Boolean(env.APPLE_ID && env.APPLE_APP_SPECIFIC_PASSWORD && env.APPLE_TEAM_ID);
  const azure = env.AZURE_SIGN_ENDPOINT && env.AZURE_SIGN_ACCOUNT && env.AZURE_SIGN_PROFILE;
  return {
    appId: "app.paprish.desktop",
    productName: "Paprish",
    copyright: "MIT License",
    directories: { output: "release", buildResources: "build" },
    files: ["dist/**/*", "package.json"],
    // From .stage, not .stage/web: electron-builder always drops a node_modules at the root of `from`.
    extraResources: [{ from: ".stage", to: ".", filter: ["python/**/*", "web/**/*"] }],
    extraMetadata: env.PAPRISH_VERSION ? { version: env.PAPRISH_VERSION } : {},
    npmRebuild: false,
    // biome-ignore lint/suspicious/noTemplateCurlyInString: electron-builder's own placeholders
    artifactName: "Paprish-${version}-${os}-${arch}.${ext}",
    publish: [{ provider: "github", owner: "esmond-adjei", repo: "paprish", releaseType: "draft" }],
    linux: {
      target: ["AppImage", "deb"],
      icon: "build/icons",
      // The dock pins by this entry id (paprish.desktop); it must match the window's app_id and WM_CLASS.
      category: "Office;Education;Science",
      desktop: { entry: { StartupWMClass: "paprish" } },
      mimeTypes: ["application/pdf"],
      executableName: "paprish",
      syncDesktopName: true,
      synopsis: "Read research papers as maps",
      maintainer: "Paprish",
    },
    mac: {
      target: ["dmg", "zip"],
      icon: "build/icon.icns",
      category: "public.app-category.education",
      // Ad hoc signing without a certificate: Apple silicon refuses to run unsigned code.
      identity: signMac ? undefined : "-",
      hardenedRuntime: signMac,
      entitlements: "build/entitlements.mac.plist",
      entitlementsInherit: "build/entitlements.mac.plist",
      notarize,
    },
    win: {
      target: ["nsis"],
      icon: "build/icon.ico",
      ...(azure && {
        azureSignOptions: {
          endpoint: env.AZURE_SIGN_ENDPOINT,
          codeSigningAccountName: env.AZURE_SIGN_ACCOUNT,
          certificateProfileName: env.AZURE_SIGN_PROFILE,
          publisherName: env.AZURE_SIGN_PUBLISHER ?? "Paprish",
        },
      }),
    },
    nsis: { oneClick: true, perMachine: false },
  };
}

mkdirSync(stage, { recursive: true });
if (!(process.argv.includes("--keep-python") && existsSync(join(stage, "python")))) await python();
webApp();
run("node", ["build.ts"], desktop);
const started = Date.now();
await build({
  projectDir: desktop,
  config: config(),
  publish: "never",
  [process.arch === "arm64" ? "arm64" : "x64"]: true,
});
console.log(
  `installers in ${join(desktop, "release")} (${((Date.now() - started) / 1000).toFixed(0)} s)`,
);
for (const f of readdirSync(join(desktop, "release")))
  if (/\.(AppImage|deb|dmg|zip|exe)$/.test(f))
    console.log(`  ${f}: ${mb(size(join(desktop, "release", f)))}`);
