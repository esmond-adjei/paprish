// Builds the website into apps/site/dist, offering the installers of the latest GitHub release.
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const site = import.meta.dirname;
const dist = join(site, "dist");
const RELEASE = "https://api.github.com/repos/esmond-adjei/paprish/releases/latest";
const SETUP = "https://github.com/esmond-adjei/paprish/blob/main/docs/SETUP.md";

/** Platform logos from Simple Icons (CC0), set inline so they take the color of the text. */
const icon = (name: string) => {
  const path = readFileSync(join(site, "icons", `${name}.svg`), "utf8").match(
    /<path d="[^"]+"/,
  )?.[0];
  return `<svg class="os" viewBox="0 0 24 24" aria-hidden="true">${path}/></svg>`;
};
const distros = `<span class="distros">${["ubuntu", "debian", "linuxmint"].map(icon).join("")}</span>`;

interface Installer {
  end: RegExp;
  button: string;
  about: string;
  run?: (file: string) => string;
}
const SYSTEMS: { id: string; name: string; logo: string; files: Installer[] }[] = [
  {
    id: "linux",
    logo: "linux",
    name: "Linux",
    files: [
      {
        end: /-amd64\.deb$/,
        button: "Download .deb",
        about: `${distros} For Ubuntu, Debian and Mint, 64-bit Intel or AMD. Best choice if you can use it.`,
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
    logo: "windows",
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
    logo: "apple",
    name: "macOS",
    files: [
      {
        end: /-mac-arm64\.dmg$/,
        button: "Download for Apple silicon",
        about:
          "For Macs with an M1 chip or later, on macOS 14 or later. Intel Macs are not supported. If macOS blocks it, open System Settings > Privacy & Security and choose Open Anyway.",
      },
    ],
  },
];

interface Asset {
  name: string;
  size: number;
  digest: string;
}
const answer = await fetch(RELEASE);
if (!answer.ok) throw new Error(`${RELEASE}: ${answer.status}`);
const { tag_name: tag, assets } = (await answer.json()) as { tag_name: string; assets: Asset[] };
const version = tag.replace(/^v/, "");
const sums: string[] = [];
const ready: string[] = [];

rmSync(dist, { recursive: true, force: true });
cpSync(join(site, "public"), join(dist, "public"), { recursive: true });
mkdirSync(join(dist, "downloads"));

const systems = SYSTEMS.map(({ id, name, logo, files }) => {
  const rows = files.flatMap(({ end, button, about, run }) => {
    const asset = assets.find((a) => end.test(a.name));
    if (!asset) return [];
    const { name: file, digest } = asset;
    if (!digest?.startsWith("sha256:")) throw new Error(`${file} has no checksum`);
    sums.push(`${digest.slice(7)}  ${file}`);
    const size = Math.round(asset.size / 1e6);
    const command = run
      ? `<div class="command"><pre tabindex="0">${run(file).replaceAll("&", "&amp;")}</pre><button type="button" class="copy" hidden>Copy</button></div>`
      : "";
    return `<div class="file"><a class="button" href="/downloads/${file}" download>${button}<small>${size} MB</small></a><p>${about}</p>${command}</div>`;
  });
  if (rows.length) ready.push(name);
  return rows.length
    ? `<div class="system" id="${id}"><div class="which"><h3>${icon(logo)}${name}</h3><p class="yours">Your system</p></div><div class="files">${rows.join("")}</div></div>`
    : `<div class="system soon" id="${id}"><h3>${icon(logo)}${name}</h3><p>There is no installer yet. Until there is, you can <a href="${SETUP}">run Paprish from its source code</a>.</p></div>`;
});
if (!ready.length) throw new Error(`release ${tag} has no installers`);

writeFileSync(join(dist, "downloads", "SHA256SUMS"), `${sums.join("\n")}\n`);
writeFileSync(join(dist, "downloads", "TAG"), `${tag}\n`);
const fill: Record<string, string> = {
  version,
  "icon-github": icon("github"),
  "icon-windows": icon("windows"),
  "icon-apple": icon("apple"),
  "icon-linux": icon("linux"),
  systems: systems.join("\n    "),
  sums: `<p class="sums"><a href="/downloads/SHA256SUMS">Checksums</a> to check that a download arrived whole.</p>`,
};
interface SamplePoint {
  id: string;
  type: string;
  label: string;
  spans: { quote: string; page: number; section: string }[];
  verification?: { status: string };
}
// The app's own sample map, cut down to what the live view shows.
const sample = JSON.parse(
  readFileSync(resolve(site, "../../fixtures/sample-papergraph.v2.json"), "utf8"),
);
const parent = new Map(
  sample.edges
    .filter((e: { type: string }) => e.type === "contains")
    .map((e: { source: string; target: string }) => [e.target, e.source]),
);
const points = sample.nodes.map((n: SamplePoint) => ({
  id: n.id,
  up: parent.get(n.id),
  type: n.type,
  label: n.label,
  quote: n.spans[0]?.quote,
  page: n.spans[0]?.page,
  section: n.spans[0]?.section,
  weak: n.verification?.status === "partial" || undefined,
}));
writeFileSync(join(dist, "public", "paper.js"), `const PAPER = ${JSON.stringify(points)};\n`);

// A new address for every changed file, so a cached style sheet never meets a newer page.
const stamped = (html: string) =>
  html.replace(/"\/([\w-]+\.(?:css|js))"/g, (_, file) => {
    const hash = createHash("sha256").update(readFileSync(join(dist, "public", file)));
    return `"/${file}?v=${hash.digest("hex").slice(0, 8)}"`;
  });
for (const file of ["index.html", "404.html"]) {
  const page = join(dist, "public", file);
  const html = readFileSync(page, "utf8").replace(/\{\{([\w-]+)\}\}/g, (_, key) => fill[key]);
  writeFileSync(page, stamped(html));
}
console.log(`site ${version} in ${dist}, for ${ready.join(", ")}`);
