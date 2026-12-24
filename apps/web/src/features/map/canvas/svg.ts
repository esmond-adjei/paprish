import { ROLES, UNDERLINE } from "@/features/map/views/mind/style";
import type { Placed } from "@/features/map/views/types";
import type { Palette } from "@/lib/palette";
import { cubic, curvePoints, elbowPoints, verticalPoints } from "./engine/edges";
import { FADE } from "./engine/text";
import { type DashStyle, inAnchor, outAnchor, type Scene } from "./scene";

type Point = [number, number];

const PAD = 48;
const DASH: Record<DashStyle, string | null> = {
  solid: null,
  dashed: "6 4",
  dotted: "1.8 3.2",
  dashdot: "7 2.5 1.5 2.5",
};
const FONT = "Inter, system-ui, sans-serif";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const n = (v: number) => Math.round(v * 10) / 10;
const path = (pts: Point[]) => pts.map(([x, y], i) => `${i ? "L" : "M"}${n(x)} ${n(y)}`).join("");

/** The tapered band a ribbon draws, as one closed outline. */
function band(pts: Point[], w0: number, w1: number) {
  const left: Point[] = [];
  const right: Point[] = [];
  pts.forEach((p, i) => {
    const prev = pts[Math.max(0, i - 1)] as Point;
    const next = pts[Math.min(pts.length - 1, i + 1)] as Point;
    const len = Math.hypot(next[0] - prev[0], next[1] - prev[1]) || 1;
    const nx = -(next[1] - prev[1]) / len;
    const ny = (next[0] - prev[0]) / len;
    const hw = Math.max((w0 + (w1 - w0) * (i / (pts.length - 1))) / 2, 0.6);
    left.push([p[0] + nx * hw, p[1] + ny * hw]);
    right.push([p[0] - nx * hw, p[1] - ny * hw]);
  });
  return `${path([...left, ...right.reverse()])}Z`;
}

/** Lays the depth stack's floors out one below the other, as flat they all lie in the same place. */
function apart(scene: Scene): Scene {
  if (!scene.floors.length) return scene;
  const down = new Map<number, number>();
  let y = 0;
  for (const f of [...scene.floors].sort((a, b) => b.z - a.z)) {
    down.set(f.z, y - f.y);
    y += f.h + PAD;
  }
  const move = <T extends { y: number; z?: number }>(o: T): T => ({
    ...o,
    y: o.y + (down.get(o.z ?? 0) ?? 0),
  });
  const zOf = new Map(scene.nodes.map((v) => [v.id, v.rect.z]));
  return {
    ...scene,
    floors: scene.floors.map(move),
    notes: scene.notes.map(move),
    nodes: scene.nodes.map((v) => ({ ...v, rect: move(v.rect) })),
    badges: scene.badges.map((b) => ({ ...b, y: move({ y: b.y, z: zOf.get(b.id) }).y })),
  };
}

/** Text whose last letters fade when it was cut. */
function lettersOf(text: string, cut: boolean): string {
  if (!cut || text.length <= FADE.length) return esc(text);
  const from = text.length - FADE.length;
  const faded = FADE.map(
    (a, i) => `<tspan fill-opacity="${a}">${esc(text.charAt(from + i))}</tspan>`,
  );
  return esc(text.slice(0, from)) + faded.join("");
}

/** The view as drawn on screen, flattened to 2D, as a standalone SVG document. */
export function sceneSvg(
  drawn: Scene,
  palette: Palette,
): { svg: string; width: number; height: number } {
  const scene = apart(drawn);
  const rects = new Map<string, Placed>(scene.nodes.map((v) => [v.id, v.rect]));
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  const grow = (x: number, y: number, w = 0, h = 0) => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x + w);
    maxY = Math.max(maxY, y + h);
  };
  for (const v of scene.nodes) grow(v.rect.x, v.rect.y, v.rect.w, v.rect.h);
  for (const f of scene.floors) grow(f.x, f.y, f.w, f.h);
  for (const t of scene.notes) grow(t.x - 4, t.y - t.size, 8, t.size * 2);
  if (!Number.isFinite(minX)) grow(0, 0, 1, 1);
  minX -= PAD;
  minY -= PAD;
  const width = Math.ceil(maxX + PAD - minX);
  const height = Math.ceil(maxY + PAD - minY);

  const out: string[] = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${n(minX)} ${n(minY)} ${width} ${height}">`,
    `<rect x="${n(minX)}" y="${n(minY)}" width="${width}" height="${height}" fill="${palette.page}"/>`,
  );
  for (const f of scene.floors)
    out.push(
      `<rect x="${n(f.x)}" y="${n(f.y)}" width="${n(f.w)}" height="${n(f.h)}" rx="12" fill="${f.fill}" fill-opacity="0.04" stroke="${f.stroke}"/>`,
    );
  for (const r of scene.rules) {
    const [x1, y1, x2, y2] = r.points;
    out.push(`<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" stroke="${r.color}"/>`);
  }
  for (const r of scene.ribbons) {
    const a = rects.get(r.from);
    const b = rects.get(r.to);
    if (!a || !b) continue;
    const pts = r.elbow
      ? elbowPoints(a, b)
      : cubic(outAnchor(a, b.side === -1 ? -1 : 1), inAnchor(b));
    out.push(
      `<path d="${band(pts as Point[], r.w0, r.w1)}" fill="${r.color}" fill-opacity="${n(r.alpha)}"/>`,
    );
  }
  const relations: string[] = [];
  // Threads join the middles of topics, so they go behind them.
  const threads: string[] = [];
  for (const e of scene.relations) {
    const a = rects.get(e.from);
    const b = rects.get(e.to);
    if (!a || !b) continue;
    const pts = (
      e.thread
        ? [
            [a.x + a.w / 2, a.y + a.h / 2],
            [b.x + b.w / 2, b.y + b.h / 2],
          ]
        : e.vertical
          ? verticalPoints(a, b)
          : curvePoints(a, b)
    ) as Point[];
    const dash = DASH[e.dash];
    let arrow = "";
    if (e.arrow && pts.length > 1) {
      const [tx, ty] = pts[pts.length - 1] as Point;
      const [px, py] = pts[pts.length - 2] as Point;
      const ang = Math.atan2(ty - py, tx - px);
      const wing = (s: number) =>
        `${n(tx - 7 * Math.cos(ang + s * 0.45))} ${n(ty - 7 * Math.sin(ang + s * 0.45))}`;
      arrow = `<path d="M${wing(-1)}L${n(tx)} ${n(ty)}L${wing(1)}" fill="none" stroke="${e.color}" stroke-opacity="${n(e.alpha)}" stroke-width="1.4"/>`;
    }
    (e.thread ? threads : relations).push(
      `<path d="${path(pts)}" fill="none" stroke="${e.color}" stroke-opacity="${n(e.alpha)}" stroke-width="1.4"${dash ? ` stroke-dasharray="${dash}"` : ""}/>${arrow}`,
    );
  }
  out.push(...threads);
  if (scene.relationsBehind) out.push(...relations);

  for (const v of scene.nodes) {
    const r = v.rect;
    const st = ROLES[r.role];
    const g: string[] = [];
    if (v.kind === "box") {
      const radius = Math.min(v.radius, r.h / 2, r.w / 2);
      g.push(
        `<rect x="${n(r.x)}" y="${n(r.y)}" width="${n(r.w)}" height="${n(r.h)}" rx="${n(radius)}" fill="${v.fill}" fill-opacity="${n(v.fillAlpha)}" stroke="${v.stroke}" stroke-width="1.5"${v.dashed ? ' stroke-dasharray="5 5"' : ""}/>`,
      );
    } else {
      g.push(
        `<line x1="${n(r.x)}" y1="${n(r.y + r.h - UNDERLINE / 2)}" x2="${n(r.x + r.w)}" y2="${n(r.y + r.h - UNDERLINE / 2)}" stroke="${v.stroke}" stroke-width="${UNDERLINE}"${v.dashed ? ' stroke-dasharray="5 4"' : ""}/>`,
      );
    }
    if (v.contribution)
      g.push(
        `<circle cx="${n(r.x + r.w - (v.kind === "box" ? 7 + 8 : 7))}" cy="${n(r.y + (v.kind === "box" ? r.h / 2 : (r.h - UNDERLINE) / 2))}" r="3" fill="${v.kind === "box" ? v.stroke : palette.accent}"/>`,
      );
    const centred = r.role !== "sub";
    const x = centred ? r.x + r.w / 2 : r.x + st.padX;
    const line = st.size * st.lineHeight;
    const tspans = v.lines
      .map(
        (t, i) =>
          `<tspan x="${n(x)}" dy="${i ? n(line) : n(st.size)}">${lettersOf(t, v.cut && i === v.lines.length - 1)}</tspan>`,
      )
      .join("");
    g.push(
      `<text x="${n(x)}" y="${n(r.y + st.padY + (line - st.size) / 2 - 2)}" font-family="${FONT}" font-size="${st.size}"${st.font === "sansMedium" ? ' font-weight="500"' : ""} fill="${v.text}"${centred ? ' text-anchor="middle"' : ""}>${tspans}</text>`,
    );
    out.push(`<g opacity="${n(v.alpha)}">${g.join("")}</g>`);
  }
  if (!scene.relationsBehind) out.push(...relations);

  for (const b of scene.badges)
    out.push(
      `<g opacity="${n(b.alpha)}"><rect x="${n(b.x - b.hw)}" y="${n(b.y - b.r)}" width="${n(b.hw * 2)}" height="${n(b.r * 2)}" rx="${n(b.r)}" fill="${palette.page}" stroke="${b.colour}" stroke-width="1.6"/><text x="${n(b.x)}" y="${n(b.y + b.size * 0.36)}" font-family="${FONT}" font-size="${b.size}" font-weight="500" fill="${b.colour}" text-anchor="middle">${esc(b.label)}</text></g>`,
    );
  for (const t of scene.notes) {
    const anchor = t.anchorX === "left" ? "start" : t.anchorX === "right" ? "end" : "middle";
    out.push(
      `<text x="${n(t.x)}" y="${n(t.y + t.size)}" font-family="${FONT}" font-size="${t.size}" fill="${t.tone === "ink" ? palette.ink : palette.muted}" text-anchor="${anchor}">${lettersOf(t.text, t.cut ?? false)}</text>`,
    );
  }
  out.push("</svg>");
  return { svg: out.join("\n"), width, height };
}

const blobUrl = (b: Blob) =>
  new Promise<string>((ok, fail) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => fail(r.error);
    r.readAsDataURL(b);
  });

/** The page's own web font, inlined as the family the SVG names: an SVG drawn as an image cannot reach it. */
async function fontFace(): Promise<string> {
  const family = getComputedStyle(document.documentElement)
    .getPropertyValue("--font-inter")
    .split(",")[0]
    ?.trim()
    .replace(/^['"]|['"]$/g, "");
  if (!family) return "";
  const rules: string[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    let list: CSSRuleList;
    try {
      list = sheet.cssRules;
    } catch {
      continue;
    }
    for (const rule of Array.from(list)) {
      if (!(rule instanceof CSSFontFaceRule)) continue;
      if (rule.style.getPropertyValue("font-family").replace(/['"]/g, "").trim() !== family)
        continue;
      const range = rule.style.getPropertyValue("unicode-range");
      if (range && !/U\+0+-/i.test(range)) continue;
      const url = /url\(["']?([^"')]+)/.exec(rule.style.getPropertyValue("src"))?.[1];
      if (!url) continue;
      const data = await blobUrl(
        await (await fetch(new URL(url, sheet.href ?? location.href))).blob(),
      );
      const weight = rule.style.getPropertyValue("font-weight") || "100 900";
      rules.push(`@font-face{font-family:"Inter";src:url(${data});font-weight:${weight};}`);
    }
  }
  return rules.join("");
}

/** Draws the SVG onto a canvas at the given scale, in the page's own fonts. */
export async function pngOf(svg: string, width: number, height: number, scale = 2): Promise<Blob> {
  const max = 16000;
  const k = Math.min(scale, max / width, max / height);
  const face = await fontFace().catch(() => "");
  const styled = face ? svg.replace(/(<svg[^>]*>)/, `$1<style>${face}</style>`) : svg;
  const img = new Image();
  img.src = URL.createObjectURL(new Blob([styled], { type: "image/svg+xml" }));
  try {
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * k);
    canvas.height = Math.round(height * k);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no 2D canvas");
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((ok, fail) =>
      canvas.toBlob((b) => (b ? ok(b) : fail(new Error("couldn't make the picture"))), "image/png"),
    );
  } finally {
    URL.revokeObjectURL(img.src);
  }
}
