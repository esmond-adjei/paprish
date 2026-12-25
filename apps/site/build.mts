// Builds the website into apps/site/dist, offering the installers found in apps/desktop/release.
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  linkSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";

const site = import.meta.dirname;
const release = resolve(site, "../desktop/release");
const dist = join(site, "dist");
const { version } = JSON.parse(readFileSync(resolve(site, "../desktop/package.json"), "utf8"));
const SETUP = "https://github.com/esmond-adjei/paprish/blob/main/docs/SETUP.md";

interface Installer {
  end: RegExp;
  button: string;
  about: string;
  run?: (file: string) => string;
}
const SYSTEMS: { id: string; name: string; files: Installer[] }[] = [
  {
    id: "linux",
    name: "Linux",
    files: [
      {
        end: /-amd64\.deb$/,
        button: "Download .deb",
        about: "For Ubuntu, Debian and Mint, 64-bit Intel or AMD. Best choice if you can use it.",
        run: (file) => `sudo apt install ./${file}`,
      },
      {
        end: /-x86_64\.AppImage$/,
        button: "Download AppImage",
        about:
          "For other distributions, 64-bit Intel or AMD. If it doesn't start, install libfuse2 first.",
        run: (file) => `chmod +x ${file} && ./${file}`,
      },
    ],
  },
  {
    id: "windows",
    name: "Windows",
    files: [
      {
        end: /-win-x64\.exe$/,
        button: "Download installer",
        about: "For 64-bit Windows. If Windows shows a warning, choose More info, then Run anyway.",
      },
    ],
  },
  {
    id: "mac",
    name: "macOS",
    files: [
      {
        end: /-mac-arm64\.dmg$/,
        button: "Download for Apple silicon",
        about:
          "For M1 and later. If macOS blocks it, open System Settings > Privacy & Security and choose Open Anyway.",
      },
      {
        end: /-mac-x64\.dmg$/,
        button: "Download for Intel",
        about: "For Macs with an Intel processor.",
      },
    ],
  },
];

const built = existsSync(release)
  ? readdirSync(release).filter((f) => f.startsWith(`Paprish-${version}-`))
  : [];
const sums: string[] = [];
const ready: string[] = [];

rmSync(join(dist, "public"), { recursive: true, force: true });
cpSync(join(site, "public"), join(dist, "public"), { recursive: true });
const downloads = join(dist, "downloads");
mkdirSync(downloads, { recursive: true });
for (const file of readdirSync(downloads)) if (!built.includes(file)) rmSync(join(downloads, file));

const systems = SYSTEMS.map(({ id, name, files }) => {
  const rows = files.flatMap(({ end, button, about, run }) => {
    const file = built.find((f) => end.test(f));
    if (!file) return [];
    const from = join(release, file);
    const to = join(downloads, file);
    if (statSync(to, { throwIfNoEntry: false })?.ino !== statSync(from).ino) {
      rmSync(to, { force: true });
      linkSync(from, to);
    }
    sums.push(`${createHash("sha256").update(readFileSync(from)).digest("hex")}  ${file}`);
    const size = Math.round(statSync(from).size / 1e6);
    return `<div class="file"><a class="button" href="/downloads/${file}" download>${button}</a><p>${about} ${size} MB.</p>${run ? `<pre>${run(file).replaceAll("&", "&amp;")}</pre>` : ""}</div>`;
  });
  if (rows.length) ready.push(name);
  return rows.length
    ? `<div class="system" id="${id}"><h3>${name}</h3><div>${rows.join("")}</div></div>`
    : `<div class="system soon" id="${id}"><h3>${name}</h3><p>There is no installer yet. Until there is, you can <a href="${SETUP}">run Paprish from its source code</a>.</p></div>`;
});
if (!ready.length)
  throw new Error(`no Paprish ${version} installers in ${release}; run make desktop-package`);

writeFileSync(join(downloads, "SHA256SUMS"), `${sums.join("\n")}\n`);
const fill: Record<string, string> = {
  version,
  ready:
    ready.length < SYSTEMS.length
      ? `${new Intl.ListFormat("en").format(ready)} only for now.`
      : "For Linux, Windows and macOS.",
  systems: systems.join("\n    "),
  sums: `<p class="sums"><a href="/downloads/SHA256SUMS">Checksums</a> to check that a download arrived whole.</p>`,
};
const page = join(dist, "public", "index.html");
writeFileSync(
  page,
  readFileSync(page, "utf8").replace(/\{\{(\w+)\}\}/g, (_, key) => fill[key]),
);
console.log(`site ${version} in ${dist}, for ${ready.join(", ")}`);
