import type { Page } from "@playwright/test";
import type { HookWindow, PaprishHook } from "@/features/map/testHook";

export interface Probe {
  zoom: number;
  tier: string;
  text: number;
  placed: number;
  selected: string[];
  collapsed: string[];
  hovered: string | null;
  view: string;
  notes: number;
}

/** Reads state through the window.__paprish test hook. */
export async function probe(page: Page): Promise<Probe> {
  return page.evaluate(() => {
    const p = (window as HookWindow).__paprish as PaprishHook;
    const s = p.store.getState();
    return {
      zoom: p.api.current?.zoom() ?? 0,
      tier: p.api.current?.tier() ?? "",
      text: p.api.current?.textCount() ?? 0,
      placed: p.layout?.placed.size ?? 0,
      selected: s.selected,
      collapsed: [...s.collapsed],
      hovered: s.hovered,
      view: p.layout?.view ?? "",
      notes: p.layout?.notes.length ?? 0,
    };
  });
}

export async function centreOf(page: Page, id: string) {
  const r = await page.evaluate((nid) => {
    const p = (window as HookWindow).__paprish as PaprishHook;
    return p.api.current?.project(nid) ?? null;
  }, id);
  if (!r) throw new Error(`${id} is not on the map`);
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

export async function badgeOf(page: Page, id: string) {
  const c = await page.evaluate((nid) => {
    const p = (window as HookWindow).__paprish as PaprishHook;
    return p.api.current?.projectBadge(nid) ?? null;
  }, id);
  if (!c) throw new Error(`${id} has no badge`);
  return c;
}

/** Waits until the camera stops moving. */
export async function settle(page: Page) {
  let last = "";
  for (let i = 0; i < 40; i++) {
    const now = await page.evaluate(() => {
      const p = (window as HookWindow).__paprish as PaprishHook;
      const r = p.api.current?.project(p.index.graph.root_id);
      return r ? `${r.x.toFixed(1)},${r.y.toFixed(1)},${r.w.toFixed(1)}` : "";
    });
    if (now === last) return;
    last = now;
    await page.waitForTimeout(80);
  }
}

export async function openMap(page: Page, query = "") {
  await page.goto(`/demo${query}`);
  await page.waitForFunction(() => {
    const p = (window as HookWindow).__paprish;
    return Boolean(p?.api.current && p.layout && p.api.current.textCount() > 0);
  });
  // Let glyph atlases and the first frames settle.
  await page.waitForTimeout(400);
}

export async function renderer(page: Page): Promise<string> {
  return page.evaluate(() => {
    const gl = document.createElement("canvas").getContext("webgl2");
    if (!gl) return "none";
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    return String(
      ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
    );
  });
}

/** The details drawer opens only on request, so tests that read a topic's details open it first. */
export async function openDetails(page: Page) {
  await page.getByRole("button", { name: "Show details" }).click();
}

/** Fits the map to the room the open drawers leave, so no topic sits under one. */
export async function fitMap(page: Page) {
  await page.evaluate(() => ((window as HookWindow).__paprish as PaprishHook).api.current?.fit());
  await settle(page);
}
