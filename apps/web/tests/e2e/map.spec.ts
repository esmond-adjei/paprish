import { expect, type Page, test } from "@playwright/test";
import type { HookWindow, PaprishHook } from "@/lib/testHook";
import { centreOf, openMap, probe } from "./helpers";

const canvas = (page: Page) => page.getByTestId("canvas");

test.describe("mind map", () => {
  test.beforeEach(async ({ page }) => {
    await openMap(page);
  });

  test("click selects, shift-click adds, Esc clears, and the panels follow", async ({ page }) => {
    const r2 = await centreOf(page, "r2");
    await page.mouse.click(r2.x, r2.y);
    expect((await probe(page)).selected).toEqual(["r2"]);
    await expect(page.getByTestId("inspector").getByRole("heading", { level: 2 })).toContainText(
      "28.4 BLEU",
    );
    await expect(page.getByTestId("live")).toContainText("Result, 28.4 BLEU");
    await expect(page.getByTestId("live")).toContainText("verified");
    await expect(page.getByRole("treeitem", { selected: true })).toHaveAttribute("data-id", "r2");

    const r3 = await centreOf(page, "r3");
    await page.keyboard.down("Shift");
    await page.mouse.click(r3.x, r3.y);
    await page.keyboard.up("Shift");
    expect((await probe(page)).selected).toEqual(["r2", "r3"]);
    await expect(page.getByTestId("inspector")).toContainText("2 nodes selected");

    await page.keyboard.press("Escape");
    expect((await probe(page)).selected).toEqual([]);
    await expect(page.getByTestId("inspector")).toHaveCount(0);
  });

  test("double-click opens a collapsed node and closes it again", async ({ page }) => {
    const before = await probe(page);
    expect(before.collapsed).toContain("m2");
    const m2 = await centreOf(page, "m2");
    await page.mouse.dblclick(m2.x, m2.y);
    await expect.poll(async () => (await probe(page)).placed).toBe(before.placed + 1);
    await page.waitForTimeout(400);
    const again = await centreOf(page, "m2");
    await page.mouse.dblclick(again.x, again.y);
    await expect.poll(async () => (await probe(page)).placed).toBe(before.placed);
  });

  test("drag pans the camera", async ({ page }) => {
    const a = await centreOf(page, "q1");
    await page.mouse.move(700, 820);
    await page.mouse.down();
    await page.mouse.move(760, 780, { steps: 6 });
    await page.mouse.up();
    const b = await centreOf(page, "q1");
    expect(b.x - a.x).toBeCloseTo(60, 0);
    expect(b.y - a.y).toBeCloseTo(-40, 0);
    expect((await probe(page)).selected).toEqual([]);
  });

  test("zooming toward the pointer walks through the four tiers", async ({ page }) => {
    const q = await centreOf(page, "q1");
    await page.mouse.move(q.x, q.y);
    const tiers = new Set<string>();
    for (const [dir, steps] of [
      [1, 6],
      [-1, 26],
    ] as const) {
      for (let i = 0; i < steps; i++) {
        await page.mouse.wheel(0, dir * 100);
        await page.waitForTimeout(40);
        const p = await probe(page);
        if (!tiers.has(p.tier)) {
          tiers.add(p.tier);
          await page.waitForTimeout(300);
          await page.screenshot({ path: `.cache/shots/tier-${p.tier}.png` });
        }
      }
    }
    expect([...tiers].sort()).toEqual(["close", "far", "mid", "near"]);
    const after = await centreOf(page, "q1");
    expect(Math.abs(after.x - q.x)).toBeLessThan(3);
    expect(Math.abs(after.y - q.y)).toBeLessThan(3);
  });

  test("hovering shows a preview card after a short delay", async ({ page }) => {
    const r2 = await centreOf(page, "r2");
    await page.mouse.move(r2.x, r2.y);
    await page.waitForTimeout(120);
    await expect(page.getByTestId("hover-card")).toHaveCount(0);
    await expect(page.getByTestId("hover-card")).toContainText("28.4 BLEU");
    await page.screenshot({ path: ".cache/shots/hover.png" });
    await page.mouse.move(5, 300);
    await expect(page.getByTestId("hover-card")).toHaveCount(0);
  });

  test("keyboard: arrows follow edges, Tab walks importance, Enter opens details", async ({
    page,
  }) => {
    await canvas(page).focus();
    await page.keyboard.press("ArrowRight");
    expect((await probe(page)).selected).toEqual(["q1"]);
    await page.keyboard.press("ArrowRight");
    const right = (await probe(page)).selected[0];
    expect(right).toBeDefined();
    expect(right).not.toBe("q1");
    await page.keyboard.press("ArrowLeft");
    expect((await probe(page)).selected).toEqual(["q1"]);

    await page.keyboard.press("Escape");
    await page.keyboard.press("Tab");
    const first = (await probe(page)).selected[0];
    await page.keyboard.press("Tab");
    const second = (await probe(page)).selected[0];
    expect(first).toBe("q1");
    expect(second).not.toBe(first);
    await expect(canvas(page)).toBeFocused();

    await page.keyboard.press("Enter");
    await expect(page.getByTestId("inspector").getByRole("heading", { level: 2 })).toBeFocused();
  });

  test("the outline selects, reveals hidden nodes and flies to them", async ({ page }) => {
    const tree = page.getByTestId("outline");
    await tree
      .getByRole("treeitem", { name: /Method: the Transformer/ })
      .first()
      .click();
    expect((await probe(page)).selected[0]).toBe("m1");

    await tree
      .getByRole("treeitem", { name: /Method: the Transformer/ })
      .first()
      .press("ArrowRight");
    await page.keyboard.press("ArrowDown");
    const next = (await probe(page)).selected[0];
    expect(next).not.toBe("m1");

    await page.evaluate(() => {
      const p = (window as HookWindow).__paprish as PaprishHook;
      p.store.getState().select("c3", { fly: true });
    });
    await expect.poll(async () => (await probe(page)).collapsed).not.toContain("m2");
    await expect(tree.locator('[data-id="c3"]')).toHaveAttribute("aria-selected", "true");
  });

  test("the toolbar zooms, fits and switches themes", async ({ page }) => {
    const z0 = (await probe(page)).zoom;
    await page.getByRole("button", { name: "Zoom in" }).click();
    await expect.poll(async () => (await probe(page)).zoom).toBeGreaterThan(z0 * 1.3);
    await page.getByRole("button", { name: /Fit the map/ }).click();
    await expect.poll(async () => (await probe(page)).zoom).toBeCloseTo(z0, 2);

    await page.getByRole("button", { name: /Theme/ }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.getByRole("button", { name: /Theme/ }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    const r2 = await centreOf(page, "r2");
    await page.mouse.click(r2.x, r2.y);
    await page.waitForTimeout(300);
    await page.screenshot({ path: ".cache/shots/dark-selected.png" });
    await page.getByRole("button", { name: /Theme/ }).click();
    await expect(page.locator("html")).not.toHaveAttribute("data-theme");
  });
});

test("light theme with a selection", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await openMap(page);
  const r2 = await centreOf(page, "r2");
  await page.mouse.click(r2.x, r2.y);
  await page.waitForTimeout(300);
  await page.screenshot({ path: ".cache/shots/light-selected.png" });
});
