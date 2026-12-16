import { expect, type Page } from "@playwright/test";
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
  await display(page, "Details");
}

/** Fits the map to the room the open drawers leave, so no topic sits under one. */
export async function fitMap(page: Page) {
  await page.evaluate(() => ((window as HookWindow).__paprish as PaprishHook).api.current?.fit());
  await settle(page);
}

/** Three seconds of silence, long enough to see a reading under way. */
function silence(seconds = 3, rate = 24000) {
  const data = rate * seconds * 2;
  const wav = Buffer.alloc(44 + data);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + data, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(data, 40);
  return wav;
}

/** A speech service that hears when `ready` and speaks when `voice`; records what it was asked to read. */
export async function fakeSpeech(page: Page, ready = true, voice = false) {
  const read: string[] = [];
  const speeds: (number | undefined)[] = [];
  const voices: (string | undefined)[] = [];
  const speech = { ready: voice, voice: "af_heart", voices: ["af_heart", "bm_george", "jf_alpha"] };
  await page.route("**/localhost:8000/speech/health", (r) =>
    ready ? r.fulfill({ json: { ready, status: "ok", speech } }) : r.abort(),
  );
  await page.route("**/localhost:8000/speech/v1/audio/speech", (r) => {
    const body = r.request().postDataJSON();
    read.push(body.input);
    speeds.push(body.speed);
    voices.push(body.voice);
    return r.fulfill({ body: silence(), contentType: "audio/wav" });
  });
  return { read, speeds, voices };
}

/** Opens a window of the paper beside the ones already there. */
export async function openWindow(page: Page, name: string, edge = "right") {
  await page.getByRole("button", { name: "Choose windows" }).click();
  const menu = page.getByTestId("windows-menu");
  await menu.getByLabel(name, { exact: true }).check();
  await menu.getByRole("button", { name: `Open ${name} on the ${edge}` }).click();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
}

/** Picks from the map's Display menu. */
export async function display(page: Page, name: string) {
  await page.getByRole("button", { name: /^Display/ }).click();
  await page
    .locator("[popover]:popover-open")
    .getByRole("button", { name: new RegExp(`^${name}`) })
    .click();
}
