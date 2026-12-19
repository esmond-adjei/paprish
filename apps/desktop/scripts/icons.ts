// Renders the mark in apps/web/src/app/icon.svg on a light tile, the icons electron-builder needs. Run after changing the SVG; the output is committed.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const out = join(import.meta.dirname, "..", "build");
const svg = readFileSync(join(import.meta.dirname, "../../web/src/app/icon.svg"), "utf8");
const mark = svg.match(/<g transform="[^"]*">([\s\S]*)<\/g><\/svg>/)?.[1];
if (!mark) throw new Error("no mark group in icon.svg");

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage();
await page.setContent(`<svg xmlns="http://www.w3.org/2000/svg"><g id="m">${mark}</g></svg>`);
const box = await page.locator("#m").evaluate((g: SVGGElement) => {
  const b = g.getBBox();
  return { x: b.x, y: b.y, width: b.width, height: b.height };
});

// A dark mark vanishes on a dark dock, so it sits on a light tile with a faint edge.
interface Tile {
  /** Tile side as a share of the icon. */
  size: number;
  /** Corner radius as a share of the tile. */
  radius: number;
  shadow: boolean;
}
const PLAIN: Tile = { size: 0.9, radius: 0.2, shadow: false };
// Apple's grid: an 824 px tile in a 1024 px icon, with a soft drop shadow.
const MAC: Tile = { size: 824 / 1024, radius: 0.2237, shadow: true };
const MARK = 0.62;

async function render(size: number, tile: Tile): Promise<Buffer> {
  const t = 1024 * tile.size;
  const at = (1024 - t) / 2;
  const edge = Math.max(1024 / size, 2);
  const m = t * MARK;
  const side = Math.max(box.width, box.height);
  const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="${size}" height="${size}">
    <defs><filter id="s" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="10" stdDeviation="12" flood-color="#000" flood-opacity="0.3"/></filter></defs>
    <rect x="${at}" y="${at}" width="${t}" height="${t}" rx="${t * tile.radius}" fill="#ffffff" ${tile.shadow ? 'filter="url(#s)"' : ""}/>
    <rect x="${at + edge / 2}" y="${at + edge / 2}" width="${t - edge}" height="${t - edge}" rx="${t * tile.radius - edge / 2}" fill="none" stroke="#08129a" stroke-opacity="0.16" stroke-width="${edge}"/>
    <svg x="${(1024 - m) / 2}" y="${(1024 - m) / 2}" width="${m}" height="${m}" viewBox="${box.x - (side - box.width) / 2} ${box.y - (side - box.height) / 2} ${side} ${side}">${mark}</svg>
  </svg>`;
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<body style="margin:0;background:transparent">${icon}</body>`);
  return page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
}

function ico(images: [number, Buffer][]): Buffer {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(([size, png], i) => {
    const at = 6 + 16 * i;
    head.writeUInt8(size >= 256 ? 0 : size, at);
    head.writeUInt8(size >= 256 ? 0 : size, at + 1);
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(png.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += png.length;
  });
  return Buffer.concat([head, ...images.map(([, png]) => png)]);
}

function icns(images: [string, Buffer][]): Buffer {
  const chunks = images.map(([type, png]) => {
    const h = Buffer.alloc(8);
    h.write(type, 0, "ascii");
    h.writeUInt32BE(png.length + 8, 4);
    return Buffer.concat([h, png]);
  });
  const h = Buffer.alloc(8);
  h.write("icns", 0, "ascii");
  h.writeUInt32BE(8 + chunks.reduce((n, c) => n + c.length, 0), 4);
  return Buffer.concat([h, ...chunks]);
}

mkdirSync(join(out, "icons"), { recursive: true });
const png = new Map<number, Buffer>();
for (const size of [16, 24, 32, 48, 64, 128, 256, 512, 1024]) {
  png.set(size, await render(size, PLAIN));
  writeFileSync(join(out, "icons", `${size}x${size}.png`), png.get(size) as Buffer);
}
writeFileSync(join(out, "icon.png"), png.get(1024) as Buffer);
writeFileSync(
  join(out, "icon.ico"),
  ico([16, 24, 32, 48, 64, 128, 256].map((s) => [s, png.get(s) as Buffer])),
);
const mac = (size: number) => render(size, MAC);
writeFileSync(
  join(out, "icon.icns"),
  icns([
    ["icp4", await mac(16)],
    ["icp5", await mac(32)],
    ["icp6", await mac(64)],
    ["ic07", await mac(128)],
    ["ic08", await mac(256)],
    ["ic09", await mac(512)],
    ["ic10", await mac(1024)],
  ]),
);
await browser.close();
