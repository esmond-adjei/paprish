import { expect, type Page, test } from "@playwright/test";
import type { HookWindow, PaprishHook } from "@/features/map/testHook";
import { card, everyKind, fakeApi, paper } from "./fakeApi";
import { badgeOf, centreOf, display, fitMap, openDetails, openMap, probe, settle } from "./helpers";

const canvas = (page: Page) => page.getByTestId("canvas");
/** Topics whose centre lies outside the map's window. */
const outside = async (page: Page) => {
  const box = await canvas(page).boundingBox();
  if (!box) throw new Error("no canvas");
  const ids = await page.evaluate(() => [
    ...(((window as HookWindow).__paprish as PaprishHook).layout?.placed.keys() ?? []),
  ]);
  const out: string[] = [];
  for (const id of ids) {
    const c = await centreOf(page, id);
    if (c.x < box.x || c.x > box.x + box.width || c.y < box.y || c.y > box.y + box.height)
      out.push(id);
  }
  return out;
};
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
    await expect(page.getByTestId("inspector")).toHaveCount(0);
  });

  test("clicking a closed branch opens it, selects it and frames it beside the details", async ({
    page,
  }) => {
    await openDetails(page);
    await fitMap(page);
    const r1 = await centreOf(page, "r1");
    await page.mouse.click(r1.x, r1.y);
    await expect.poll(async () => (await probe(page)).placed).toBe(7 + 7);
    expect((await probe(page)).selected).toEqual(["r1"]);
    await expect(drawerHeading(page)).toContainText("Results");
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

  test("double-clicking a closed topic opens it; double-clicking it again closes it", async ({
    page,
  }) => {
    const twice = async () => {
      const r1 = await centreOf(page, "r1");
      await page.mouse.dblclick(r1.x, r1.y, { delay: 40 });
      await settle(page);
    };
    await twice();
    expect((await probe(page)).collapsed).not.toContain("r1");
    expect((await probe(page)).placed).toBe(14);
    await twice();
    expect((await probe(page)).collapsed).toContain("r1");
  });

  test("the whole map refits when its window narrows, until the reader moves it", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 560, height: 900 });
    await expect.poll(() => outside(page)).toEqual([]);
    await settle(page);
    const { zoom } = await probe(page);
    expect(zoom).toBeLessThan(0.9);

    await page.mouse.move(280, 820);
    await page.mouse.down();
    await page.mouse.move(300, 780, { steps: 4 });
    await page.mouse.up();
    await page.setViewportSize({ width: 1200, height: 900 });
    await page.waitForTimeout(600);
    expect((await probe(page)).zoom).toBe(zoom);
  });

  test("the map is drawn again when the graphics context comes back", async ({ page }) => {
    const picture = async () => (await canvas(page).screenshot()).length;
    const before = await picture();
    await page.evaluate(async () => {
      const gl = document.querySelector("canvas")?.getContext("webgl2");
      const ext = gl?.getExtension("WEBGL_lose_context");
      ext?.loseContext();
      await new Promise((done) => setTimeout(done, 200));
      ext?.restoreContext();
    });
    await expect.poll(picture).toBeGreaterThan(before * 0.9);
  });

  test("a count badge opens its branch without changing the selection", async ({ page }) => {
    const b = await badgeOf(page, "m1");
    await page.mouse.click(b.x, b.y);
    await expect.poll(async () => (await probe(page)).collapsed).not.toContain("m1");
    expect((await probe(page)).selected).toEqual([]);
  });

  test("shift-click adds to the selection; Esc closes the details, then clears the selection", async ({
    page,
  }) => {
    await openDetails(page);
    await fitMap(page);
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
    await expect(page.getByTestId("inspector")).toHaveCount(0);
    expect((await probe(page)).selected).toEqual(["q1", "k1"]);
    await page.keyboard.press("Escape");
    expect((await probe(page)).selected).toEqual([]);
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
    await openDetails(page);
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
    await box.fill("e");
    await expect(page.getByRole("option")).toHaveCount(12);
    for (let i = 1; i < 12; i++) await page.keyboard.press("ArrowDown");
    const last = page.getByRole("option").last();
    await expect(last).toHaveAttribute("aria-selected", "true");
    await expect(last).toBeInViewport({ ratio: 1 });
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

    // Folding the topic away with the mouse leaves its closest open parent to Tab to.
    await tree.locator('[data-id="m1"] button').first().click();
    await expect(tree.locator('[tabindex="0"]')).toHaveAttribute("data-id", "m1");

    await page.getByRole("button", { name: "Hide outline" }).first().click();
    await expect(page.getByRole("tree")).toHaveCount(1);
  });

  test("selecting a topic leaves the details shut; the toggle opens them for whatever is chosen", async ({
    page,
  }) => {
    await openDetails(page);
    const drawer = page.getByRole("complementary", { name: "Details" });
    await expect(drawer).toContainText("Select a topic on the map");
    await drawer.getByRole("button", { name: "Collapse details" }).click();
    await expect(drawer).toHaveCount(0);

    const q1 = await centreOf(page, "q1");
    await page.mouse.click(q1.x, q1.y);
    expect((await probe(page)).selected).toEqual(["q1"]);
    await expect(page.getByTestId("inspector")).toHaveCount(0);

    await openDetails(page);
    await expect(drawerHeading(page)).toBeVisible();
    await page.getByRole("button", { name: "Display" }).click();
    await expect(
      page.locator("[popover]:popover-open").getByRole("button", { name: /^Details/ }),
    ).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "Display" }).click();
    await page.getByRole("button", { name: "Collapse details" }).click();
    await expect(page.getByTestId("inspector")).toHaveCount(0);
    await page.getByRole("button", { name: "Expand details" }).click();
    await expect(drawerHeading(page)).toBeVisible();
    await page.getByRole("button", { name: "Collapse details" }).click();
    expect((await probe(page)).selected).toEqual(["q1"]);

    await page.reload();
    await page.waitForFunction(() => Boolean((window as HookWindow).__paprish?.layout));
    await openDetails(page);
    await expect(page.getByRole("complementary", { name: "Details" })).toContainText(
      "Select a topic",
    );
    await page.reload();
    await expect(page.getByRole("complementary", { name: "Details" })).toBeVisible();
  });

  test("details docked below a narrow map resize by their top edge", async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 700 });
    await openDetails(page);
    const sheet = page.getByRole("complementary", { name: "Details" });
    const before = (await sheet.boundingBox())?.height ?? 0;
    expect((await sheet.boundingBox())?.width).toBe(800);
    const edge = page.getByRole("separator", { name: "Resize details" });
    const box = await edge.boundingBox();
    if (!box) throw new Error("no handle");
    await page.mouse.move(box.x + 200, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 200, box.y + box.height / 2 - 100, { steps: 5 });
    await page.mouse.up();
    await expect.poll(async () => (await sheet.boundingBox())?.height ?? 0).toBe(before + 100);
    await edge.focus();
    await page.keyboard.press("ArrowDown");
    await expect.poll(async () => (await sheet.boundingBox())?.height ?? 0).toBe(before + 84);

    await page.keyboard.press("End");
    await expect.poll(async () => (await sheet.boundingBox())?.height ?? 0).toBeGreaterThan(400);
    await fitMap(page);
    expect((await probe(page)).zoom).toBeGreaterThan(0.15);
  });

  test("the outline opens from the map, resizes, and closes from its header; O and I toggle it and the details", async ({
    page,
  }) => {
    await page.getByRole("button", { name: "Show outline" }).click();
    await expect(page.getByRole("button", { name: "Show outline" })).toHaveCount(0);
    const tree = page.getByTestId("outline");
    const before = (await tree.boundingBox())?.width ?? 0;
    await page.getByRole("separator", { name: "Resize outline" }).focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect.poll(async () => (await tree.boundingBox())?.width ?? 0).toBe(before + 32);
    await page.getByRole("button", { name: "Hide outline" }).click();
    await expect(page.getByRole("button", { name: "Show outline" })).toBeVisible();
    await expect(page.getByRole("separator", { name: "Resize outline" })).toHaveCount(0);

    await canvas(page).focus();
    await page.keyboard.press("o");
    await expect(page.getByTestId("outline")).toBeVisible();
    await page.keyboard.press("i");
    await expect(page.getByRole("complementary", { name: "Details" })).toBeVisible();
    await page.keyboard.press("o");
    await page.keyboard.press("i");
    await expect(page.getByRole("button", { name: "Show outline" })).toBeVisible();
    await expect(page.getByRole("complementary", { name: "Details" })).toHaveCount(0);
  });

  test("exports the view as a picture and the map as an outline", async ({ page }) => {
    const save = async (name: string) => {
      await page.getByRole("button", { name: "Export the map" }).click();
      const [file] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("button", { name }).click(),
      ]);
      return file;
    };
    const png = await save("Picture (PNG)");
    expect(png.suggestedFilename()).toMatch(/ - Mind map\.png$/);
    const bytes = await (await png.createReadStream()).toArray();
    expect(Buffer.concat(bytes).subarray(1, 4).toString()).toBe("PNG");

    const md = await save("Outline (Markdown)");
    const text = Buffer.concat(await (await md.createReadStream()).toArray()).toString();
    expect(text).toMatch(/^# /);
    expect(text).toContain("- **Results: better translation, less training**");
  });

  test("the key explains the marks, can show failed claims, and opens right under its button", async ({
    page,
  }) => {
    await display(page, "Key");
    const key = page.getByTestId("key");
    await expect(key).toContainText("Results: better translation");
    await expect(key).toContainText("Only partly found in the paper");
    // A name too long for its line unfolds on a click; one that fits is plain text.
    const long = key.getByRole("button", { name: /^Results: better translation/ });
    await expect(long).toHaveAttribute("aria-expanded", "false");
    const folded = (await long.boundingBox())?.height ?? 0;
    await long.click();
    await expect(long).toHaveAttribute("aria-expanded", "true");
    expect((await long.boundingBox())?.height).toBeGreaterThan(folded * 1.5);
    await expect(key.getByRole("button", { name: "Claims", exact: true })).toHaveCount(0);
    await key.getByRole("checkbox").check();
    expect(
      await page.evaluate(
        () => ((window as HookWindow).__paprish as PaprishHook).store.getState().hideFailed,
      ),
    ).toBe(false);
    await page.keyboard.press("Escape");
    await expect(key).toHaveCount(0);

    await display(page, "Key");
    await key.getByText("Only partly found in the paper").click();
    await expect(key).toBeVisible();
    await page.getByRole("button", { name: "Zoom in" }).click();
    await expect(key).toHaveCount(0);

    await openDetails(page);
    const button = page.getByRole("button", { name: "Display" });
    await display(page, "Key");
    const b = await button.boundingBox();
    const k = await page.getByTestId("key").boundingBox();
    const m = await canvas(page).boundingBox();
    if (!b || !k || !m) throw new Error("not on screen");
    expect(b.x).toBeGreaterThan(m.x);
    expect(b.x + b.width).toBeLessThanOrEqual(m.x + m.width);
    expect(k.y).toBeGreaterThanOrEqual(b.y + b.height);
    expect(k.y - (b.y + b.height)).toBeLessThan(24);
    expect(Math.abs(k.x + k.width - (b.x + b.width))).toBeLessThan(60);
    const drawer = await page.getByRole("complementary", { name: "Details" }).boundingBox();
    expect(k.x + k.width).toBeLessThanOrEqual(drawer?.x ?? 0);
  });

  test("one button opens every branch, then closes them, with the whole map in view", async ({
    page,
  }) => {
    const expand = page.getByRole("button", { name: "Expand all" });
    const collapse = page.getByRole("button", { name: "Collapse all" });
    await expand.click();
    await expect(collapse).toBeVisible();
    await expect.poll(async () => (await probe(page)).placed).toBeGreaterThan(20);
    await settle(page);
    expect(await outside(page)).toEqual([]);

    // A selected point inside a branch would open it again, so the selection moves to the branch.
    const r2 = await centreOf(page, "r2");
    await page.mouse.click(r2.x, r2.y);
    await expect.poll(async () => (await probe(page)).selected).toEqual(["r2"]);
    await collapse.click();
    await expect.poll(async () => (await probe(page)).placed).toBe(7);
    expect((await probe(page)).selected).toEqual(["r1"]);
    await expect(expand).toBeVisible();

    await page.getByTestId("views").getByRole("button", { name: "Argument" }).click();
    await expect(expand).toHaveCount(0);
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
});

test.describe("other views", () => {
  test.beforeEach(async ({ page }) => {
    await openMap(page);
  });

  const views = (page: Page) => page.getByTestId("views");
  const inside = async (page: Page, id: string) => {
    const c = await centreOf(page, id);
    const box = await canvas(page).boundingBox();
    return Boolean(
      box && c.x > box.x && c.x < box.x + box.width && c.y > box.y && c.y < box.y + box.height,
    );
  };

  test("each view redraws the same topics and keeps the selection in sight", async ({ page }) => {
    const m1 = await centreOf(page, "m1");
    await page.mouse.click(m1.x, m1.y);
    await expect.poll(async () => (await probe(page)).selected).toEqual(["m1"]);

    for (const [key, view, label] of [
      ["2", "layers", "Layers"],
      ["3", "argument", "Argument"],
      ["4", "citations", "Citations"],
    ] as const) {
      await page.keyboard.press(key);
      await expect.poll(async () => (await probe(page)).view).toBe(view);
      await expect(views(page).getByRole("button", { name: label })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      expect((await probe(page)).selected).toEqual(["m1"]);
      await settle(page);
      expect(await inside(page, "m1")).toBe(true);
    }

    await page.reload();
    await page.waitForFunction(() => Boolean((window as HookWindow).__paprish?.layout));
    await expect.poll(async () => (await probe(page)).view).toBe("citations");
    await views(page).getByRole("button", { name: "Mind map" }).click();
    await expect.poll(async () => (await probe(page)).view).toBe("mind");
  });

  test("layers open level by level", async ({ page }) => {
    await views(page).getByRole("button", { name: "Layers" }).click();
    const top = (await probe(page)).placed;
    await page.getByRole("button", { name: "Show details" }).click();
    await expect.poll(async () => (await probe(page)).placed).toBeGreaterThan(top);
    expect((await probe(page)).notes).toBe(0);
    await expect(page.getByRole("button", { name: "Sources" })).toHaveCount(0);
    await page.getByRole("button", { name: "Main points only" }).click();
    await expect.poll(async () => (await probe(page)).collapsed).toContain("p0");
    expect((await probe(page)).placed).toBe(top);
  });

  test("a topic outside the view says so, and arrow keys follow the layout", async ({ page }) => {
    const l1 = await centreOf(page, "l1");
    await page.mouse.click(l1.x, l1.y);
    await page.keyboard.press("4");
    const note = page.getByRole("status").filter({ hasText: "in this view" });
    await expect(note).toBeVisible();
    await page.keyboard.press("1");
    await expect(note).toHaveCount(0);

    await page.keyboard.press("3");
    await expect.poll(async () => (await probe(page)).view).toBe("argument");
    await page.evaluate(() => (window as HookWindow).__paprish?.store.getState().select("g0"));
    await canvas(page).focus();
    await page.keyboard.press("ArrowLeft");
    const picked = (await probe(page)).selected[0] ?? "";
    const type = await page.evaluate(
      (id) => (window as HookWindow).__paprish?.index.byId.get(id)?.type,
      picked,
    );
    expect(type).toMatch(/claim|limitation|question/);
  });
});

test.describe("3D", () => {
  test.beforeEach(async ({ page }) => {
    await openMap(page);
  });

  const orbit = (page: Page) =>
    page.evaluate(() => (window as HookWindow).__paprish?.api.current?.orbit() ?? null);

  test("D tilts the map up into 3D, topics stay clickable, and D lands back on the same flat view", async ({
    page,
  }) => {
    const before = await centreOf(page, "r1");
    await page.keyboard.press("d");
    await expect.poll(async () => (await orbit(page))?.k).toBe(1);
    expect((await orbit(page))?.pitch).toBeGreaterThan(0.5);
    await expect(page.getByRole("button", { name: "3D" })).toHaveAttribute("aria-pressed", "true");
    expect((await probe(page)).tier).toBe("map");

    const r1 = await centreOf(page, "r1");
    await page.mouse.click(r1.x, r1.y);
    await expect.poll(async () => (await probe(page)).selected).toEqual(["r1"]);
    await openDetails(page);
    await expect(drawerHeading(page)).toContainText("Results");
    await page.keyboard.press("Escape");

    await page.keyboard.press("r");
    await expect.poll(async () => (await orbit(page))?.yaw).toBeCloseTo(0);
    await page.keyboard.press("d");
    await expect.poll(async () => orbit(page)).toBeNull();
    await settle(page);
    const after = await centreOf(page, "r1");
    expect(Math.abs(after.x - before.x)).toBeLessThan(400);
    expect(Math.abs(after.y - before.y)).toBeLessThan(400);
  });

  test("dragging turns the camera and R sets it upright again", async ({ page }) => {
    await page.keyboard.press("d");
    await expect.poll(async () => (await orbit(page))?.k).toBe(1);
    const box = await canvas(page).boundingBox();
    if (!box) throw new Error("no canvas");
    const y = box.y + box.height - 60;
    await page.mouse.move(box.x + 80, y);
    await page.mouse.down();
    await page.mouse.move(box.x + 280, y - 40, { steps: 8 });
    await page.mouse.up();
    expect(Math.abs((await orbit(page))?.yaw ?? 0)).toBeGreaterThan(0.4);
    await page.keyboard.press("r");
    await expect.poll(async () => Math.abs((await orbit(page))?.yaw ?? 1)).toBeLessThan(0.01);
  });

  test("the depth stack opens in 3D, scrolling dives down its floors, and flattening shows layers", async ({
    page,
  }) => {
    await page.keyboard.press("5");
    await expect.poll(async () => (await probe(page)).view).toBe("stack");
    await expect.poll(async () => (await orbit(page))?.k).toBe(1);
    expect((await orbit(page))?.tz).toBeCloseTo(0);
    const box = await canvas(page).boundingBox();
    if (!box) throw new Error("no canvas");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 300);
    await expect.poll(async () => (await orbit(page))?.tz ?? 0).toBeLessThan(-200);

    await page.keyboard.press("d");
    await expect.poll(async () => (await probe(page)).view).toBe("layers");
    await expect.poll(async () => orbit(page)).toBeNull();
    await expect(page.getByRole("button", { name: "3D" })).toHaveAttribute("aria-pressed", "false");
    await expect.poll(() => outside(page)).toEqual([]);

    await page.keyboard.press("5");
    await expect.poll(async () => (await orbit(page))?.k).toBe(1);
    await page.evaluate(() => (window as HookWindow).__paprish?.store.getState().select("r2"));
    await page.keyboard.press("d");
    await expect.poll(async () => orbit(page)).toBeNull();
    await expect
      .poll(async () => {
        const r2 = await centreOf(page, "r2");
        return Math.hypot(r2.x - (box.x + box.width / 2), r2.y - (box.y + box.height / 2));
      })
      .toBeLessThan(5);
  });
});

test("a badge follows its topic, and a still map with one draws no frames", async ({ page }) => {
  await page.addInitScript(() => {
    const raf = window.requestAnimationFrame.bind(window);
    Object.assign(window, { frames: 0 });
    window.requestAnimationFrame = (f) => {
      (window as unknown as { frames: number }).frames++;
      return raf(f);
    };
  });
  const api = await fakeApi(page, [paper({ graph_version: 2 })]);
  api.cards = [card({ ...everyKind().find((c) => c.id === "link"), id: "link" })];
  await page.goto("/p/p1?show=map");
  await display(page, "Recall strength");
  const badge = page.getByTestId("ask-badge");
  await expect(badge).toBeVisible();
  await settle(page);

  const at = await badge.boundingBox();
  const box = await canvas(page).boundingBox();
  if (!at || !box) throw new Error("not on screen");
  await page.mouse.move(box.x + 40, box.y + box.height - 40);
  await page.mouse.down();
  await page.mouse.move(box.x + 100, box.y + box.height - 80, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => Math.round(((await badge.boundingBox())?.x ?? 0) - at.x)).toBe(60);

  const frames = () => page.evaluate(() => (window as unknown as { frames: number }).frames);
  await expect
    .poll(async () => {
      const before = await frames();
      await page.waitForTimeout(500);
      return (await frames()) - before;
    })
    .toBe(0);
});
