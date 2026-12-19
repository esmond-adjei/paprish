// Renders apps/web/src/app/icon.svg into the icons electron-builder needs. Run after changing the SVG; the output is committed.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const out = join(import.meta.dirname, "..", "build");
const svg = readFileSync(join(import.meta.dirname, "../../web/src/app/icon.svg"), "utf8");
const src = `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage();

async function render(size: number, inset = 0): Promise<Buffer> {
  await page.setViewportSize({ width: size, height: size });
  const pad = Math.round(size * inset);
  await page.setContent(
    `<body style="margin:0;background:transparent"><img src="${src}" style="display:block;margin:${pad}px;width:${size - 2 * pad}px;height:${size - 2 * pad}px"></body>`,
  );
  await page.locator("img").evaluate((img: HTMLImageElement) => img.decode());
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
  png.set(size, await render(size));
  writeFileSync(join(out, "icons", `${size}x${size}.png`), png.get(size) as Buffer);
}
writeFileSync(join(out, "icon.png"), png.get(1024) as Buffer);
writeFileSync(
  join(out, "icon.ico"),
  ico([16, 24, 32, 48, 64, 128, 256].map((s) => [s, png.get(s) as Buffer])),
);
// macOS icons keep a margin around the artwork, about 10% each side.
const mac = async (size: number) => render(size, 0.1);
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
