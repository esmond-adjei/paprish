import { expect, test } from "@playwright/test";
import type { HookWindow, PaprishHook } from "@/features/map/testHook";
import { openMap, probe, renderer } from "./helpers";

test("renders the sample mind map", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(`${m.text()} ${m.location().url}`));
  page.on("response", (r) => r.status() >= 400 && errors.push(`${r.status()} ${r.url()}`));
  await openMap(page);
  console.log("renderer:", await renderer(page));
  const p = await probe(page);
  console.log(p);
  await page.screenshot({ path: ".cache/shots/smoke.png" });
  expect(errors).toEqual([]);
});

test("renders a 2,000 node synthetic graph", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openMap(page, "?synthetic=2000&seed=3");
  const start = await probe(page);
  expect(start.placed).toBeLessThan(10);
  expect(start.collapsed.length).toBeGreaterThan(0);

  await page.evaluate(() => {
    const p = (window as HookWindow).__paprish as PaprishHook;
    p.store.getState().resetCollapsed(new Set());
  });
  await expect.poll(async () => (await probe(page)).placed).toBeGreaterThan(1500);
  await page.getByRole("button", { name: "Show the whole map" }).click();
  await page.waitForTimeout(700);
  expect((await probe(page)).tier).toBe("far");
  await page.screenshot({ path: ".cache/shots/synthetic-2000.png" });
  await page.getByRole("button", { name: "Zoom in" }).click();
  await page.getByRole("button", { name: "Zoom in" }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: ".cache/shots/synthetic-2000-zoomed.png" });
  expect(errors).toEqual([]);
});
