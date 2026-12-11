import { expect, type Page, test } from "@playwright/test";
import type { HookWindow, PaprishHook } from "@/lib/testHook";
import { badgeOf, centreOf, openMap, probe, settle } from "./helpers";

const canvas = (page: Page) => page.getByTestId("canvas");
const drawerHeading = (page: Page) =>
  page.getByTestId("inspector").getByRole("heading", { level: 2 });

test.describe("mind map", () => {
  test.beforeEach(async ({ page }) => {
    await openMap(page);
  });

  test("opens on a readable centre: the main claim and its branches, nothing else", async ({
    page,
  }) => {
    const p = await probe(page);
    expect(p.placed).toBe(7);
    expect(p.zoom).toBeGreaterThanOrEqual(0.9);
    expect(p.tier).toBe("map");
    const view = page.viewportSize() ?? { width: 0, height: 0 };
    for (const id of ["g0", "q1", "a1", "m1", "r1", "l1", "k1"]) {
      const c = await centreOf(page, id);
      expect(c.x).toBeGreaterThan(0);
      expect(c.x).toBeLessThan(view.width);
      expect(c.y).toBeGreaterThan(56);
      expect(c.y).toBeLessThan(view.height);
    }
    await expect(page.getByTestId("hint")).toBeVisible();
    await expect(page.getByTestId("inspector")).toHaveCount(0);
  });

  test("clicking a closed branch opens it, selects it and frames it beside the details", async ({
    page,
  }) => {
    const r1 = await centreOf(page, "r1");
    await page.mouse.click(r1.x, r1.y);
    await expect.poll(async () => (await probe(page)).placed).toBe(7 + 7);
    expect((await probe(page)).selected).toEqual(["r1"]);
    await expect(drawerHeading(page)).toContainText("Results");
    await expect(page.getByTestId("breadcrumbs")).toContainText("Results");
    await settle(page);
    const drawer = await page.getByTestId("inspector").boundingBox();
    for (const id of ["r1", "r2", "f1"]) {
      const c = await centreOf(page, id);
      expect(c.x).toBeLessThan(drawer?.x ?? 0);
    }

    await page.mouse.click(...(Object.values(await badgeOf(page, "r1")) as [number, number]));
    await expect.poll(async () => (await probe(page)).placed).toBe(7);
    expect((await probe(page)).collapsed).toContain("r1");
  });

  test("a count badge opens its branch without changing the selection", async ({ page }) => {
    const b = await badgeOf(page, "m1");
    await page.mouse.click(b.x, b.y);
    await expect.poll(async () => (await probe(page)).collapsed).not.toContain("m1");
    expect((await probe(page)).selected).toEqual([]);
  });

  test("shift-click adds to the selection, Esc clears it and closes the details", async ({
    page,
  }) => {
    const q1 = await centreOf(page, "q1");
    await page.mouse.click(q1.x, q1.y);
    await settle(page);
    const k1 = await centreOf(page, "k1");
    await page.keyboard.down("Shift");
    await page.mouse.click(k1.x, k1.y);
    await page.keyboard.up("Shift");
    expect((await probe(page)).selected).toEqual(["q1", "k1"]);
    await expect(page.getByTestId("inspector")).toContainText("2 topics selected");
    await expect(page.getByTestId("live")).toContainText("Definition");

    await page.keyboard.press("Escape");
    expect((await probe(page)).selected).toEqual([]);
    await expect(page.getByTestId("inspector")).toHaveCount(0);
  });

  test("drag pans the camera", async ({ page }) => {
    const a = await centreOf(page, "g0");
    await page.mouse.move(700, 820);
    await page.mouse.down();
    await page.mouse.move(760, 780, { steps: 6 });
    await page.mouse.up();
    const b = await centreOf(page, "g0");
    expect(b.x - a.x).toBeCloseTo(60, 0);
    expect(b.y - a.y).toBeCloseTo(-40, 0);
    expect((await probe(page)).selected).toEqual([]);
  });

  test("zooming toward the pointer keeps it fixed and switches to overview labels far out", async ({
    page,
  }) => {
    const g = await centreOf(page, "g0");
    await page.mouse.move(g.x, g.y);
    const tiers = new Set<string>();
    for (let i = 0; i < 14; i++) {
      await page.mouse.wheel(0, 100);
      await page.waitForTimeout(40);
      tiers.add((await probe(page)).tier);
    }
    expect([...tiers].sort()).toEqual(["far", "map"]);
    await page.waitForTimeout(300);
    await page.screenshot({ path: ".cache/shots/overview.png" });
    expect((await probe(page)).text).toBeGreaterThan(0);
    const after = await centreOf(page, "g0");
    expect(Math.abs(after.x - g.x)).toBeLessThan(3);
    expect(Math.abs(after.y - g.y)).toBeLessThan(3);
  });

  test("hovering shows the summary after a short delay", async ({ page }) => {
    const r1 = await centreOf(page, "r1");
    await page.mouse.move(r1.x, r1.y);
    await page.waitForTimeout(120);
    await expect(page.getByTestId("hover-card")).toHaveCount(0);
    await expect(page.getByTestId("hover-card")).toContainText("Higher BLEU");
    await page.mouse.move(5, 300);
    await expect(page.getByTestId("hover-card")).toHaveCount(0);
  });

  test("keyboard: arrows move between topics, Space opens, Tab walks importance, Enter reads", async ({
    page,
  }) => {
    await canvas(page).focus();
    await page.keyboard.press("ArrowRight");
    expect((await probe(page)).selected).toEqual(["g0"]);
    await page.keyboard.press("ArrowRight");
    const right = (await probe(page)).selected[0] ?? "";
    expect(right).not.toBe("g0");
    await page.keyboard.press("ArrowLeft");
    expect((await probe(page)).selected).toEqual(["g0"]);

    await page.keyboard.press("ArrowLeft");
    const left = (await probe(page)).selected[0] ?? "";
    await page.keyboard.press(" ");
    await expect.poll(async () => (await probe(page)).collapsed).not.toContain(left);

    await page.keyboard.press("Escape");
    await page.keyboard.press("Tab");
    expect((await probe(page)).selected[0]).toBe("g0");
    await page.keyboard.press("Tab");
    expect((await probe(page)).selected[0]).not.toBe("g0");
    await expect(canvas(page)).toBeFocused();

    await page.keyboard.press("Enter");
    await expect(drawerHeading(page)).toBeFocused();
  });

  test("search finds a topic hidden inside a closed branch and flies to it", async ({ page }) => {
    await page.keyboard.press("Control+k");
    const box = page.getByRole("combobox");
    await expect(box).toBeFocused();
    await box.fill("bleu german");
    await expect(page.getByRole("option").first()).toContainText("28.4 BLEU");
    await page.screenshot({ path: ".cache/shots/search.png" });
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("search")).toHaveCount(0);
    expect((await probe(page)).selected).toEqual(["r2"]);
    await expect.poll(async () => (await probe(page)).collapsed).not.toContain("r1");
    await expect(drawerHeading(page)).toContainText("28.4 BLEU");

    await page.keyboard.press("/");
    await expect(page.getByTestId("search")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("search")).toHaveCount(0);
    expect((await probe(page)).selected).toEqual(["r2"]);
  });

  test("the outline drawer selects topics and stays in the accessibility tree when hidden", async ({
    page,
  }) => {
    await expect(page.getByRole("tree")).toHaveCount(1);
    await page.getByRole("button", { name: "Show outline" }).click();
    const tree = page.getByTestId("outline");
    await tree
      .getByRole("treeitem", { name: /Method: the Transformer/ })
      .first()
      .click();
    expect((await probe(page)).selected[0]).toBe("m1");
    await page.screenshot({ path: ".cache/shots/outline.png" });

    await page.evaluate(() => {
      const p = (window as HookWindow).__paprish as PaprishHook;
      p.store.getState().select("c3", { fly: true });
    });
    await expect.poll(async () => (await probe(page)).collapsed).not.toContain("m2");
    await expect(tree.locator('[data-id="c3"]')).toHaveAttribute("aria-selected", "true");

    await page.getByRole("button", { name: "Hide outline" }).first().click();
    await expect(page.getByRole("tree")).toHaveCount(1);
  });

  test("the key explains the marks and can show failed claims", async ({ page }) => {
    await page.getByRole("button", { name: "Key" }).click();
    const key = page.getByTestId("key");
    await expect(key).toContainText("Results: better translation");
    await expect(key).toContainText("Only partly found in the paper");
    await key.getByRole("checkbox").check();
    expect(
      await page.evaluate(
        () => ((window as HookWindow).__paprish as PaprishHook).store.getState().hideFailed,
      ),
    ).toBe(false);
    await page.keyboard.press("Escape");
    await expect(key).toHaveCount(0);
  });

  test("zoom controls and theme switch", async ({ page }) => {
    const z0 = (await probe(page)).zoom;
    await page.getByRole("button", { name: "Zoom in" }).click();
    await expect.poll(async () => (await probe(page)).zoom).toBeGreaterThan(z0 * 1.3);
    await page.getByRole("button", { name: "Show the whole map" }).click();
    await expect.poll(async () => (await probe(page)).zoom).toBeCloseTo(z0, 2);

    await page.getByRole("button", { name: /Theme/ }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.getByRole("button", { name: /Theme/ }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.getByRole("button", { name: /Theme/ }).click();
    await expect(page.locator("html")).not.toHaveAttribute("data-theme");
  });

  test("the tip stays dismissed", async ({ page }) => {
    await page.getByRole("button", { name: "Dismiss the tip" }).click();
    await expect(page.getByTestId("hint")).toHaveCount(0);
    await page.reload();
    await page.waitForTimeout(800);
    await expect(page.getByTestId("hint")).toHaveCount(0);
  });
});
