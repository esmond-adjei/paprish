import { writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import type { MapApi } from "@/features/map/canvas/api";
import type { HookWindow, PaprishHook } from "@/features/map/testHook";
import { openMap, renderer } from "../e2e/helpers";

const NODES = 2000;
const TARGET_FPS = 60;
const TARGET_FPS_3D = 30;
const SECONDS = 4;

interface Run {
  scenario: string;
  frames: number;
  fps: number;
  p95: number;
  worst: number;
}

test.setTimeout(120_000);

test(`60 fps pan and zoom, 30 fps in 3D, at ${NODES} nodes`, async ({ page }) => {
  const t0 = Date.now();
  await openMap(page, `?synthetic=${NODES}&seed=1&bench=1`);
  const loadMs = Date.now() - t0;
  const gpu = await renderer(page);

  const counts = await page.evaluate(() => {
    const p = (window as HookWindow).__paprish as PaprishHook;
    return { placed: p.layout?.placed.size ?? 0, edges: p.index.graph.edges.length };
  });
  expect(counts.placed).toBe(NODES);
  expect(counts.edges).toBeGreaterThanOrEqual(4800);

  const scenarios = [
    "pan-map",
    "pan-overview",
    "zoom-sweep",
    "pan-close",
    "orbit-3d",
    "dive-stack",
  ] as const;
  const runs: Run[] = [];
  for (const scenario of scenarios) {
    if (scenario === "orbit-3d" || scenario === "dive-stack") {
      await page.evaluate((s) => {
        const store = ((window as HookWindow).__paprish as PaprishHook).store.getState();
        if (s === "dive-stack") store.setView("stack");
        else store.setThreeD(true);
      }, scenario);
      await page.waitForTimeout(1500);
      const camera = await page.evaluate(() =>
        ((window as HookWindow).__paprish as PaprishHook).api.current?.orbit(),
      );
      expect(camera?.k).toBe(1);
    }
    const result = await page.evaluate(
      ({ scenario, seconds }) =>
        new Promise<{ times: number[] }>((resolve) => {
          const p = (window as HookWindow).__paprish as PaprishHook;
          const api = p.api.current as MapApi;
          const placed = [...(p.layout?.placed.values() ?? [])];
          const xs = placed.map((r) => r.x);
          const ys = placed.map((r) => r.y);
          const minX = Math.min(...xs);
          const maxX = Math.max(...xs);
          const minY = Math.min(...ys);
          const maxY = Math.max(...ys);
          const cx = (minX + maxX) / 2;
          const cy = (minY + maxY) / 2;
          const times: number[] = [];
          let start = 0;
          let last = 0;
          const tick = (now: number) => {
            if (!start) start = last = now;
            else times.push(now - last);
            last = now;
            const t = (now - start) / 1000;
            const k = t / seconds;
            if (scenario === "pan-map")
              api.setView(cx + Math.sin(k * 6.28) * 1500, minY + (maxY - minY) * k, 0.6);
            if (scenario === "pan-overview")
              api.setView(cx + Math.sin(k * 6.28) * 2000, cy + Math.cos(k * 6.28) * 3000, 0.1);
            if (scenario === "zoom-sweep")
              api.setView(cx, cy, 0.05 * 40 ** (0.5 - 0.5 * Math.cos(k * 6.28)));
            if (scenario === "pan-close") api.setView(cx + 600 * k, minY + (maxY - minY) * k, 2);
            if (scenario === "orbit-3d") api.setOrbit({ yaw: k * 6.28, pitch: 0.6 + 0.4 * k });
            if (scenario === "dive-stack")
              api.setOrbit({ tz: -k * 1800, yaw: Math.sin(k * 6.28) * 0.5, dist: 3000 });
            if (t < seconds) requestAnimationFrame(tick);
            else resolve({ times });
          };
          requestAnimationFrame(tick);
        }),
      { scenario, seconds: SECONDS },
    );
    const sorted = [...result.times].sort((a, b) => a - b);
    const avg = sorted.reduce((s, x) => s + x, 0) / sorted.length;
    runs.push({
      scenario,
      frames: sorted.length,
      fps: Math.round((1000 / avg) * 10) / 10,
      p95: Math.round((sorted[Math.floor(sorted.length * 0.95)] ?? 0) * 10) / 10,
      worst: Math.round((sorted.at(-1) ?? 0) * 10) / 10,
    });
  }

  const report = {
    date: new Date().toISOString(),
    gpu,
    nodes: counts.placed,
    edges: counts.edges,
    loadMs,
    runs,
  };
  writeFileSync(".cache/bench.json", `${JSON.stringify(report, null, 2)}\n`);
  console.log(
    `\nGPU: ${gpu}\n${counts.placed} nodes, ${counts.edges} edges, first frame with text after ${loadMs} ms`,
  );
  console.table(runs);

  for (const r of runs) {
    const target =
      r.scenario.includes("3d") || r.scenario.includes("stack") ? TARGET_FPS_3D : TARGET_FPS;
    expect.soft(r.fps, `${r.scenario} average fps`).toBeGreaterThanOrEqual(target * 0.95);
    expect.soft(r.p95, `${r.scenario} p95 frame ms`).toBeLessThanOrEqual(1000 / (target * 0.9));
  }
});
