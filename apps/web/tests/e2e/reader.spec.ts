import { expect, type Locator, type Page, test } from "@playwright/test";
import type { Term } from "@/types/library";
import { type FakeApi, fakeApi, paper } from "./fakeApi";
import { display, openDetails, openWindow, probe } from "./helpers";

const drawer = (page: Page) => page.getByTestId("inspector").getByRole("heading", { level: 2 });
const line = (page: Page, text: string) => page.locator(".textLayer span", { hasText: text });
const layout = (page: Page, name: "Map" | "Split" | "PDF") =>
  page.getByRole("group", { name: "Windows" }).getByRole("button", { name, exact: true }).click();

async function selectLine(page: Page, text: string, letGoAt?: { x: number; y: number }) {
  const r = await line(page, text).boundingBox();
  if (!r) throw new Error("no such line");
  await page.mouse.move(r.x + 1, r.y + r.height / 2);
  await page.mouse.down();
  await page.mouse.move(r.x + r.width - 1, r.y + r.height / 2, { steps: 6 });
  if (letGoAt) await page.mouse.move(letGoAt.x, letGoAt.y, { steps: 6 });
  await page.mouse.up();
}

test.describe("reader", () => {
  let api: FakeApi;

  test.beforeEach(async ({ page }) => {
    api = await fakeApi(page, [paper({ graph_version: 2 })]);
    await page.goto("/p/p1");
    await expect(page.locator(".mark-map").first()).toBeVisible();
    await page.waitForFunction(() => "__paprish" in window);
  });

  test("a highlight lies on its sentence and opens its topic on the map", async ({ page }) => {
    const mark = await page.locator('[data-mark="q1"]').boundingBox();
    const text = await line(page, "faster sorting").boundingBox();
    if (!mark || !text) throw new Error("nothing to compare");
    expect(Math.abs(mark.y + mark.height / 2 - (text.y + text.height / 2))).toBeLessThan(5);
    expect(Math.abs(mark.x - text.x)).toBeLessThan(3);

    await openDetails(page);
    await line(page, "faster sorting").click();
    await expect(page.getByTestId("inspector")).toBeVisible();
    expect((await probe(page)).selected).toEqual(["q1"]);
  });

  test("a quiet button near the end of the paper goes back to the first page", async ({ page }) => {
    const back = page.getByRole("button", { name: "Back to the first page" });
    const pages = page.locator(".pdf-scroll");
    await expect(page.locator(".mark-map").first()).toBeVisible();
    await expect(back).toHaveCount(0);
    await pages.evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await expect(back).toBeVisible();
    await back.click();
    await expect.poll(() => pages.evaluate((el) => el.scrollTop)).toBe(0);
    await expect(back).toHaveCount(0);
  });

  test("highlights can be hidden, and stay hidden after a reload", async ({ page }) => {
    const toggle = page
      .getByRole("toolbar", { name: "PDF tools" })
      .getByRole("button", { name: "Show the map's highlights" });
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await toggle.click();
    await expect(page.locator(".mark-map")).toHaveCount(0);
    await page.reload();
    await expect(page.locator(".textLayer").first()).toContainText("faster sorting");
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator(".mark-map")).toHaveCount(0);
    await toggle.click();
    await expect(page.locator(".mark-map").first()).toBeVisible();
  });

  test("a pinch, Ctrl and the wheel, or Ctrl and plus or minus zoom the PDF and not the page", async ({
    page,
  }) => {
    const zoom = page.getByTestId("pdf-zoom");
    const percent = async () => Number((await zoom.textContent())?.replace("%", ""));
    // Where the first highlight sits on its page, as a share of the page's height.
    const markOnPage = () =>
      page
        .locator(".mark-map")
        .first()
        .evaluate((m) => {
          const p = m.closest(".page")?.getBoundingClientRect();
          return p ? (m.getBoundingClientRect().y - p.y) / p.height : -1;
        });
    await expect(page.locator(".mark-map").first()).toBeVisible();
    const before = await percent();
    const at = await markOnPage();
    const box = await page.locator(".pdf-scroll").boundingBox();
    if (!box) throw new Error("no PDF");
    await page.mouse.move(box.x + box.width / 2, box.y + 200);

    await page.keyboard.down("Control");
    await page.mouse.wheel(0, -100);
    await page.keyboard.up("Control");
    await expect.poll(percent).toBe(Math.round(before * 1.1));
    // Mid-zoom, before the page is drawn again, the highlight keeps its place on the page.
    expect(Math.abs((await markOnPage()) - at)).toBeLessThan(0.005);

    // A trackpad pinch: Ctrl is set on the event, but no key is down.
    await page.evaluate(() => {
      const el = document.querySelector(".pdf-scroll") as HTMLElement;
      const r = el.getBoundingClientRect();
      for (let i = 0; i < 4; i++)
        el.dispatchEvent(
          new WheelEvent("wheel", {
            deltaY: -5,
            ctrlKey: true,
            clientX: r.x + 100,
            clientY: r.y + 100,
            bubbles: true,
            cancelable: true,
          }),
        );
    });
    await expect.poll(percent).toBeGreaterThan(Math.round(before * 1.1));
    expect(await percent()).toBeLessThan(before * 1.4);
    expect(await page.evaluate(() => window.visualViewport?.scale ?? 1)).toBe(1);
    const pinched = await percent();

    await page.locator(".pdf-scroll").focus();
    await page.keyboard.press("Control+Minus");
    await expect.poll(percent).toBeLessThan(pinched);
    await page.keyboard.press("Control+0");
    await expect.poll(percent).toBe(before);

    await zoom.dblclick();
    await expect(zoom).toHaveText("100%");
  });

  test("in the dark tone, a page not yet drawn is dark rather than white", async ({ page }) => {
    await page.evaluate(() => localStorage.setItem("paprish.reader.theme", "dark"));
    await page.reload();
    const sheet = page.locator(".pdfViewer .page").first();
    await expect(sheet).toBeVisible();
    expect(
      await sheet.evaluate((el) => getComputedStyle(el).getPropertyValue("--page-bg-color").trim()),
    ).toBe("#1c1c1c");
  });

  test("choosing a topic on the map brings its quote into view", async ({ page }) => {
    await openDetails(page);
    await expect(page.getByLabel("Page", { exact: true })).toHaveValue("1");
    await page.getByTestId("open-search").click();
    await page.getByPlaceholder("Search topics, summaries and quotes").fill("28.4 BLEU English");
    await page.keyboard.press("Enter");
    await expect(drawer(page)).toContainText("28.4");
    await expect(page.locator('[data-mark="r2"]')).toBeInViewport();
  });

  test("selected text becomes a note that can be edited, saved and deleted", async ({ page }) => {
    await selectLine(page, "Plain words");
    await page.getByRole("button", { name: "Comment", exact: true }).click();
    await page.getByRole("textbox", { name: "Comment" }).fill("Remember this");
    await page.getByRole("button", { name: "Highlight in blue" }).click();
    await page.getByRole("button", { name: "Close comment" }).click();
    await expect.poll(() => api.notes[0]?.comment).toBe("Remember this");
    expect(api.notes[0]?.color).toBe("blue");
    expect(api.notes[0]?.quote).toContain("Plain words for the reader");
    expect(api.notes[0]?.bboxes).toHaveLength(1);

    await page.reload();
    await page.getByRole("button", { name: "Highlights", exact: true }).click();
    await expect(page.getByText("Remember this")).toBeVisible();
    await expect(page.locator(".mark-own")).toBeVisible();
    await page.getByText("Remember this").click();
    await expect(page.locator(".mark-focus").first()).toBeVisible();
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Save highlights and notes" }).click();
    expect((await download).suggestedFilename()).toBe("A small paper.md");

    await line(page, "Plain words").click();
    await expect(page.getByRole("textbox", { name: "Comment" })).toHaveValue("Remember this");
    await page.getByRole("button", { name: "Delete highlight" }).click();
    await expect(page.locator(".mark-own")).toHaveCount(0);
    expect(api.notes).toEqual([]);
  });

  test("a comment outlives a reload while its card is open, and a save that fails", async ({
    page,
  }) => {
    await selectLine(page, "Plain words");
    await page.getByRole("button", { name: "Comment", exact: true }).click();
    const comment = page.getByRole("textbox", { name: "Comment" });
    await comment.fill("Kept by itself");
    await expect.poll(() => api.notes[0]?.comment).toBe("Kept by itself");
    await page.reload();
    await line(page, "Plain words").click();
    await expect(comment).toHaveValue("Kept by itself");

    api.down = true;
    await comment.fill("Typed while away");
    await page.getByRole("button", { name: "Close comment" }).click();
    await expect(page.getByTestId("reader").getByRole("alert")).toContainText("wasn't saved");
    api.down = false;
    await line(page, "Plain words").click();
    await expect(comment).toHaveValue("Typed while away");
    await expect.poll(() => api.notes[0]?.comment).toBe("Typed while away");
  });

  test("highlights copy from the menu, go to the notes later, and stay shown when the map's are off", async ({
    page,
  }) => {
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await selectLine(page, "Plain words");
    const bar = page.getByRole("toolbar", { name: "Highlight the selection" });
    await bar.getByRole("button", { name: "Copy" }).click();
    await expect(bar.getByRole("button", { name: "Copied" })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("Plain words");
    await bar.getByRole("button", { name: "Highlight in green" }).click();
    await expect(page.locator(".mark-own")).toBeVisible();

    await page
      .getByRole("toolbar", { name: "PDF tools" })
      .getByRole("button", { name: "Show the map's highlights" })
      .click();
    await expect(page.locator(".mark-map")).toHaveCount(0);
    await expect(page.locator(".mark-own")).toBeVisible();
    await page.getByRole("button", { name: "Highlights", exact: true }).click();
    await page.getByRole("button", { name: "Show them" }).click();
    await expect(page.locator(".mark-map").first()).toBeVisible();

    await line(page, "Plain words").click();
    const card = page.getByRole("dialog", { name: "Your comment" });
    await page.evaluate(() => navigator.clipboard.writeText(""));
    await card.getByRole("button", { name: "Copy" }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("Plain words");
    await card.getByRole("button", { name: "To notes" }).click();
    await expect(card.getByRole("button", { name: "Added to the notes" })).toBeVisible();
    await expect(page.locator(".note-quote")).toContainText("Plain words for the reader");
  });

  test("a citation shows the work it points to, ready to add", async ({ page }) => {
    const r = await line(page, "studied before").boundingBox();
    const scale = (r?.height ?? 12) / 12;
    if (!r) throw new Error("no such line");
    await page.mouse.move(r.x + 140 * scale, r.y + r.height / 2, { steps: 3 });
    await expect(page.getByTestId("citation")).toContainText("Fast sorts");
    await page.getByRole("button", { name: "Add to library" }).click();
    await expect(page).toHaveURL(/\/p\/new$/);
  });

  test("key terms are underlined once a page, explain themselves and can be turned off", async ({
    page,
  }) => {
    await page.getByRole("button", { name: "Terms" }).click();
    await expect(page.locator(".term-line")).toHaveCount(0);
    await page.getByRole("button", { name: "Find key terms" }).click();
    const underline = page.locator(".term-line");
    await expect(underline).toHaveCount(1);
    const side = page.getByRole("complementary", { name: "Reader panel" });
    await side.getByRole("heading").click();
    await page.keyboard.press("Control+k");
    await expect(side.getByLabel("Find a term")).toBeFocused();

    const r = await underline.boundingBox();
    if (!r) throw new Error("no underline");
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2, { steps: 3 });
    await expect(page.getByTestId("term")).toContainText("Putting items in order.");
    await page.getByRole("button", { name: "Explained on page 2" }).click();
    await expect(page.getByLabel("Page", { exact: true })).toHaveValue("2");

    const toggle = page.getByRole("button", { name: "Underline in the PDF" });
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect(underline).toHaveCount(0);
  });

  test("term underlines stay through zooming in and out", async ({ page }) => {
    await page.getByRole("button", { name: "Terms" }).click();
    await page.getByRole("button", { name: "Find key terms" }).click();
    const underline = page.locator(".term-line");
    await expect(underline).toHaveCount(1);
    await page.getByRole("button", { name: "Zoom into the PDF" }).click();
    await page.waitForTimeout(600);
    await expect(underline).toHaveCount(1);
    await page.getByRole("button", { name: "Zoom out of the PDF" }).click();
    await page.waitForTimeout(600);
    await expect(underline).toHaveCount(1);
  });

  test("a term's meaning gives way to an open card and comes back after it", async ({ page }) => {
    await page.getByRole("button", { name: "Terms" }).click();
    await page.getByRole("button", { name: "Find key terms" }).click();
    await layout(page, "PDF");
    const underline = page.locator(".term-line");
    await expect(page.getByTestId("canvas")).toHaveCount(0);
    const point = async () => {
      const r = await underline.boundingBox();
      if (!r) throw new Error("no underline");
      await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2, { steps: 3 });
    };
    await point();
    await expect(page.getByTestId("term")).toBeVisible();
    await page.mouse.down();
    await page.mouse.up();
    await expect(page.getByRole("button", { name: "Show on the map" })).toBeVisible();
    await expect(page.getByTestId("term")).toHaveCount(0);
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await point();
    await expect(page.getByTestId("term")).toBeVisible();
  });

  test("the open highlight is underlined in its own colour", async ({ page }) => {
    await line(page, "faster sorting").click();
    const mark = page.locator('[data-mark="q1"]');
    await expect(mark).toHaveClass(/mark-active/);
    await expect(mark).toHaveCSS("box-shadow", "rgb(139, 104, 221) 0px -2px 0px 0px inset");
    await expect(mark).toHaveCSS("outline-style", "none");
  });

  test("find, outline and filters", async ({ page }) => {
    await line(page, "faster sorting").click();
    await page.keyboard.press("Control+k");
    await expect(page.getByLabel("Find in the PDF text")).toBeFocused();
    await page.getByRole("button", { name: "Close find" }).click();
    await page.keyboard.press("Control+f");
    await page.getByLabel("Find in the PDF text").fill("second page");
    await expect(page.getByTestId("found")).toHaveText("1 of 1");
    await expect(page.getByLabel("Page", { exact: true })).toHaveValue("2");
    await page.getByRole("button", { name: "Close find" }).click();

    await page.getByRole("button", { name: "Highlights", exact: true }).click();
    await page.getByRole("button", { name: /^Question(?!s in the margin)/ }).click();
    // The topic clicked above may still be selected, and the selected one always shows.
    await expect(page.locator('[data-mark="q1"]:not(.mark-active)')).toHaveCount(0);
    await page.getByRole("button", { name: "Outline", exact: true }).click();
    const background = page.getByRole("button", { name: /^1\.1\s*Background/ });
    // Reading page 2, so the first section is folded.
    await expect(background).toHaveCount(0);
    await page.getByRole("button", { name: "Unfold Introduction" }).click();
    await expect(background).toBeVisible();
    await page.getByRole("button", { name: "Fold Introduction" }).click();
    await expect(background).toHaveCount(0);
    await page.getByRole("button", { name: /^1\s*Introduction/ }).click();
    await expect(page.getByLabel("Page", { exact: true })).toHaveValue("1");
  });

  test("the menu and the comment card go when another tab is picked", async ({ page }) => {
    const bar = page.getByRole("toolbar", { name: "Highlight the selection" });
    const library = page.getByRole("link", { name: "paprish" });
    await selectLine(page, "Plain words");
    await expect(bar).toBeVisible();
    await library.click();
    await expect(bar).toHaveCount(0);
    await page.getByRole("tab", { name: "A small paper" }).click();
    await selectLine(page, "Plain words");
    await page.getByRole("button", { name: "Comment", exact: true }).click();
    await page.getByRole("textbox", { name: "Comment" }).fill("Half a thought");
    await library.click();
    await expect(page.getByTestId("note")).toHaveCount(0);
    await expect.poll(() => api.notes[0]?.comment).toBe("Half a thought");
  });

  test("a selection let go outside the PDF offers its menu, and Escape or finding closes it", async ({
    page,
  }) => {
    const bar = page.getByRole("toolbar", { name: "Highlight the selection" });
    const selection = () => page.evaluate(() => getSelection()?.toString() ?? "");
    const status = await page.getByRole("region", { name: "Status bar" }).boundingBox();
    if (!status) throw new Error("no status bar");
    await selectLine(page, "Plain words", { x: status.x + status.width / 2, y: status.y + 5 });
    await expect(bar).toBeVisible();
    await page.keyboard.press("Control+f");
    await expect(page.getByLabel("Find in the PDF text")).toBeFocused();
    await expect(bar).toHaveCount(0);
    await selectLine(page, "Plain words");
    await expect(bar).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(bar).toHaveCount(0);
    expect(await selection()).toBe("");
    await expect(page.getByLabel("Find in the PDF text")).toBeVisible();
  });

  test("a card opened on the way out of the PDF closes again", async ({ page }) => {
    const r = await line(page, "studied before").boundingBox();
    if (!r) throw new Error("no such line");
    const cited = [r.x + 140 * (r.height / 12), r.y + r.height / 2] as const;
    await page.mouse.move(...cited, { steps: 3 });
    await expect(page.getByTestId("citation")).toBeVisible();
    await page.mouse.move(cited[0], 5);
    await expect(page.getByTestId("citation")).toHaveCount(0);
  });

  test("the PDF stays where the reader left it when the map changes or the PDF opens again", async ({
    page,
  }) => {
    const pages = page.locator(".pdf-scroll");
    const top = () => pages.evaluate((el) => el.scrollTop);
    await page.evaluate(() => {
      const w = window as unknown as import("@/features/map/testHook").HookWindow;
      w.__paprish?.store.getState().select("r2");
    });
    await expect.poll(top).toBeGreaterThan(300);
    // A smooth scroll still under way would win over the one below.
    await page.waitForTimeout(1200);
    await pages.evaluate((el) => el.scrollTo(0, 0));

    await openWindow(page, "Chat");
    const chat = page.getByRole("region", { name: "Ask about the paper" });
    await chat.getByRole("textbox", { name: "Your question" }).fill("How fast?");
    await page.keyboard.press("Enter");
    await chat.getByRole("button", { name: "Add to the map" }).click();
    await expect(chat.getByRole("button", { name: "Take it off the map" })).toBeVisible();
    await page.waitForTimeout(800);
    expect(await top()).toBe(0);

    await page.getByRole("button", { name: "Close PDF" }).click();
    await expect(page.getByTestId("reader")).toHaveCount(0);
    await openWindow(page, "PDF");
    await expect(line(page, "faster sorting")).toBeVisible();
    await page.waitForTimeout(800);
    expect(await top()).toBe(0);
  });

  test("PDF alone explains a highlight, and leads back to the map", async ({ page }) => {
    await openDetails(page);
    await layout(page, "PDF");
    await expect(page.getByTestId("canvas")).toHaveCount(0);
    await expect(page.locator(".mark-map").first()).toBeVisible();
    await line(page, "faster sorting").click();
    await page.getByRole("button", { name: "Show on the map" }).click();
    await expect(page.getByTestId("canvas")).toBeVisible();
    await expect(drawer(page)).toBeVisible();

    await layout(page, "PDF");
    await layout(page, "Split");
    await expect(drawer(page)).toBeVisible();
  });

  test("a topic can be renamed, re-ranked, noted and hidden, and every change undone", async ({
    page,
  }) => {
    const known = (id: string) =>
      page.evaluate((id) => {
        const w = window as unknown as import("@/features/map/testHook").HookWindow;
        return w.__paprish?.index.byId.get(id)?.label ?? null;
      }, id);
    await openDetails(page);
    await page.evaluate(() => {
      const w = window as unknown as import("@/features/map/testHook").HookWindow;
      w.__paprish?.store.getState().select("m1");
    });
    const panel = page.getByTestId("inspector");
    await expect(drawer(page)).toHaveText("Method: the Transformer");
    const change = async (what: string) => {
      await panel.getByRole("button", { name: "Change this topic" }).click();
      await page.getByRole("button", { name: what }).click();
    };

    await change("Rename");
    await panel.getByRole("textbox", { name: "Topic name" }).fill("How the Transformer works");
    await page.keyboard.press("Enter");
    await expect(drawer(page)).toHaveText("How the Transformer works");
    await expect(panel.getByText("Changed by you")).toBeVisible();
    await change("Less central");
    await expect(panel.getByText("80%")).toBeVisible();
    await change("Add a note");
    await panel
      .getByRole("textbox", { name: "Your note on this topic" })
      .fill("Read section 3 twice");
    await drawer(page).click();
    await expect
      .poll(() => api.edits[0])
      .toMatchObject({
        node_id: "m1",
        label: "How the Transformer works",
        importance: 0.8,
        note: "Read section 3 twice",
        anchor_label: "Method: the Transformer",
      });

    await page.reload();
    await expect.poll(() => known("m1")).toBe("How the Transformer works");

    await page.evaluate(() => {
      const w = window as unknown as import("@/features/map/testHook").HookWindow;
      w.__paprish?.store.getState().select("m1");
    });
    await change("Hide from the map");
    await expect.poll(() => known("m1")).toBeNull();
    await display(page, "Key");
    await page.getByRole("button", { name: "Show “Method: the Transformer” again" }).click();
    await expect.poll(() => known("m1")).toBe("How the Transformer works");
    await page.keyboard.press("Escape");

    await page.evaluate(() => {
      const w = window as unknown as import("@/features/map/testHook").HookWindow;
      w.__paprish?.store.getState().select("m1");
    });
    await change("Undo my changes");
    await expect(drawer(page)).toHaveText("Method: the Transformer");
    await expect.poll(() => api.edits.length).toBe(0);
  });

  test("a chat answer goes on the map as a topic under what it cites, and comes off again", async ({
    page,
  }) => {
    const topic = () =>
      page.evaluate(() => {
        const w = window as unknown as import("@/features/map/testHook").HookWindow;
        const i = w.__paprish?.index;
        const n = i?.graph.nodes.find((x) => x.tags?.includes("yours"));
        return n ? { label: n.label, summary: n.summary, under: i?.parent.get(n.id) } : null;
      });
    await openWindow(page, "Chat");
    const ask = page.getByRole("region", { name: "Ask about the paper" });
    await ask.getByRole("textbox", { name: "Your question" }).fill("How fast is it?");
    await page.keyboard.press("Enter");
    const answer = ask.getByTestId("answer");
    await expect(answer).toContainText("It sorts quickly");
    await answer.getByRole("button", { name: "Add to the map" }).click();
    await expect
      .poll(topic)
      .toMatchObject({ label: "How fast is it?", summary: "It sorts quickly (p. 2)." });
    expect(api.edits[0]?.added?.spans?.[0]?.sentence_ids).toEqual(["s0007"]);
    await answer.getByRole("button", { name: "Take it off the map" }).click();
    await expect.poll(topic).toBeNull();
    expect(api.edits).toEqual([]);
  });

  test("the map can be read in plain words or expert terms, each made once and remembered", async ({
    page,
  }) => {
    const label = () =>
      page.evaluate(() => {
        const w = window as unknown as import("@/features/map/testHook").HookWindow;
        return w.__paprish?.index.byId.get("m1")?.label;
      });
    const choose = async (name: string) => {
      await display(page, name);
    };
    await expect.poll(label).toBe("Method: the Transformer");
    await choose("Layman");
    await expect.poll(label).toBe("How it works, in plain words");
    await page.reload();
    await expect.poll(label).toBe("How it works, in plain words");
    expect(api.lensMade).toBe(1);
    await choose("Expert");
    await expect.poll(label).toBe("Transformer: stacked self-attention");
    await choose("Standard");
    await expect.poll(label).toBe("Method: the Transformer");
    expect(api.lensMade).toBe(2);
  });

  test("earlier map versions stay available", async ({ page }) => {
    const root = () =>
      page.evaluate(() => {
        const w = window as unknown as import("@/features/map/testHook").HookWindow;
        return w.__paprish?.index.byId.get("g0")?.label;
      });
    await expect.poll(root).toBe("Map version 2");
    await page.getByLabel("Map version").selectOption("1");
    await expect.poll(root).toBe("Map version 1");
  });
});

test("a paper kept behind another tab shows on the click, before its route arrives", async ({
  page,
}) => {
  await fakeApi(page, [paper({ id: "p1", title: "First" }), paper({ id: "p2", title: "Second" })]);
  await page.goto("/p/p2");
  await expect(page.locator('[data-tab="/p/p2"]')).toBeVisible();
  await page.goto("/p/p1");
  await expect(page.getByTestId("canvas")).toBeVisible();
  await page.locator('[data-tab="/p/p2"] [role=tab]').click();
  await expect(page.locator('[data-page="p2"]').getByTestId("canvas")).toBeVisible();
  await page.route(/\/p\/p1\?_rsc=/, async (route) => {
    await new Promise((r) => setTimeout(r, 3000));
    await route.continue();
  });
  await page.locator('[data-tab="/p/p1"] [role=tab]').click();
  await expect(page.locator('[data-page="p1"]')).not.toHaveAttribute("inert", { timeout: 2000 });
  await expect(page).toHaveURL(/\/p\/p2$/);
  await expect(page).toHaveURL(/\/p\/p1$/, { timeout: 8000 });
});

test("clicking another tab and straight back stays on the tab clicked last", async ({ page }) => {
  await fakeApi(page, [
    paper({ graph_version: 2 }),
    paper({ id: "p2", title: "Another paper", graph_version: 2 }),
  ]);
  await page.goto("/p/p2");
  await expect(page.getByRole("tab", { name: "Another paper" })).toBeVisible();
  await page.goto("/p/p1");
  const first = page.getByRole("tab", { name: "A small paper" });
  await expect(first).toBeVisible();
  await page.evaluate(() => {
    const tab = (name: string) =>
      [...document.querySelectorAll<HTMLElement>("[role=tab]")].find((t) =>
        t.textContent?.includes(name),
      );
    tab("Another paper")?.click();
    setTimeout(() => tab("A small paper")?.click(), 10);
  });
  // Long enough for a route that lost the race to have arrived.
  await page.waitForTimeout(1500);
  await expect(page).toHaveURL(/\/p\/p1$/);
  await expect(page.locator('[data-page="p1"]')).not.toHaveAttribute("inert");
  await expect(first).toHaveAttribute("aria-selected", "true");
});

test("a paper opened while its text and map cannot be had gets both once they can", async ({
  page,
}) => {
  await fakeApi(page, [paper({ graph_version: 2 })]);
  let away = true;
  await page.route(/\/papers\/p1\/(document|graph)/, (r) => (away ? r.abort() : r.fallback()));
  await page.goto("/p/p1");
  const notice = page.locator("[data-page=p1]").getByText("Can't reach Paprish");
  await expect(notice).toBeVisible();
  away = false;
  await expect(page.locator(".mark-map").first()).toBeVisible();
  await expect(notice).toHaveCount(0);
  await openWindow(page, "Chat");
  await expect(page.getByRole("textbox", { name: "Your question" })).toBeVisible();
});

test("an unknown paper leads back to the library", async ({ page }) => {
  await fakeApi(page, []);
  await page.goto("/p/nope");
  await expect(page.getByText("isn't in your library")).toBeVisible();
  await expect(page.getByRole("tab")).toHaveCount(0);
  await expect(page).toHaveTitle("Paprish");
  await page.getByRole("link", { name: "Back to your library" }).click();
  await expect(page).toHaveURL("/");
});

test.describe("panels", () => {
  test.beforeEach(async ({ page }) => {
    await fakeApi(page, [paper({ graph_version: 2 })]);
    await page.goto("/p/p1");
    await expect(page.locator(".mark-map").first()).toBeVisible();
  });

  const names = (buttons: Locator) =>
    buttons.evaluateAll((all) => all.map((b) => b.getAttribute("aria-label")));
  const shown = (page: Page) => page.locator(".dv-tab:visible").allTextContents();
  const left = async (page: Page, name: "Map" | "PDF") =>
    (await (name === "PDF" ? page.getByTestId("reader") : page.getByTestId("canvas")).boundingBox())
      ?.x ?? -1;
  const checked = (page: Page) =>
    page.getByRole("group", { name: "Windows" }).getByRole("button", { pressed: true });

  test("each window's own controls share its title row, its name stays put, and it closes from its own button", async ({
    page,
  }) => {
    await openWindow(page, "Chat");
    const row = (name: string) =>
      page.locator(".dv-tabs-and-actions-container", {
        has: page.locator(".dv-tab", { hasText: name }),
      });
    await expect(row("Map").getByRole("button", { name: "Layers" })).toBeVisible();
    await expect(row("PDF").getByRole("toolbar", { name: "Page and zoom" })).toBeVisible();
    await expect(row("Chat").getByRole("button", { name: "New conversation" })).toHaveCount(1);
    const ask = await row("Chat").boundingBox();
    const log = await page.getByRole("log", { name: "Conversation" }).boundingBox();
    expect((log?.y ?? 0) - ((ask?.y ?? 0) + (ask?.height ?? 0))).toBeLessThan(2);

    const name = row("Chat").locator(".dock-title");
    await row("Chat")
      .locator("span", { hasText: /^New conversation$/ })
      .first()
      .hover();
    await expect(name).toHaveText("Chat");
    await expect(row("Chat").locator(".dv-tab")).toHaveCSS("cursor", "grab");

    await row("Chat").getByRole("button", { name: "Close Chat" }).click();
    await expect(page.locator(".dv-tab", { hasText: "Chat" })).toHaveCount(0);
    await expect(checked(page)).toHaveAccessibleName("Split");
  });

  test("a panel moves by dragging its title, and every title shows after a reload", async ({
    page,
  }) => {
    const pdf = await page.getByTestId("reader").boundingBox();
    if (!pdf) throw new Error("no PDF panel");
    const dragMap = (x: number) =>
      page
        .locator(".dv-tab", { hasText: "Map" })
        .dragTo(page.getByTestId("reader"), { targetPosition: { x, y: pdf.height / 2 } });
    await dragMap(pdf.width - 12);
    await expect.poll(() => left(page, "Map")).toBeGreaterThan(await left(page, "PDF"));

    await page.evaluate(() => {
      const hide = (node: unknown): number => {
        if (!node || typeof node !== "object") return 0;
        const own = "views" in node;
        if (own) Object.assign(node, { hideHeader: true });
        return Number(own) + Object.values(node).reduce((n: number, v) => n + hide(v), 0);
      };
      const layout = JSON.parse(localStorage.getItem("paprish.dock.v1") ?? "{}");
      if (hide(layout) < 2) throw new Error("no saved groups to hide");
      localStorage.setItem("paprish.dock.v1", JSON.stringify(layout));
    });
    await page.reload();
    await expect(page.locator(".dv-tab:visible")).toHaveText(["PDF", "Map"]);

    await dragMap(12);
    await expect.poll(() => left(page, "Map")).toBeLessThan(await left(page, "PDF"));
  });

  test("topic details open as their own panel and the layout is remembered", async ({ page }) => {
    expect(await shown(page)).toEqual(["Map", "PDF"]);
    await expect(page.locator(".dv-tab:visible")).toHaveText(["Map", "PDF"]);
    await openWindow(page, "Topic details");
    await expect(
      page.getByText("Select a topic on the map or a highlight in the PDF."),
    ).toBeVisible();

    await line(page, "faster sorting").click();
    await expect(page.getByRole("complementary", { name: "Details" })).toHaveCount(1);
    await expect(page.getByTestId("inspector")).toBeVisible();
    await expect.poll(() => names(checked(page))).toEqual(["PDF", "Map", "Topic details"]);

    await page.getByRole("button", { name: "Choose windows" }).click();
    await page.getByRole("button", { name: "Move Map to the right" }).click();
    await expect.poll(() => left(page, "Map")).toBeGreaterThan(await left(page, "PDF"));

    await page.reload();
    await expect
      .poll(async () => (await shown(page)).sort())
      .toEqual(["Map", "PDF", "Topic details"]);
    await expect.poll(() => left(page, "Map")).toBeGreaterThan(await left(page, "PDF"));

    await page.getByRole("button", { name: "Choose windows" }).click();
    await page.getByRole("button", { name: "Reset layout" }).click();
    await expect.poll(() => shown(page)).toEqual(["Map", "PDF"]);
    await expect(checked(page)).toHaveAccessibleName("Split");
  });

  test("a window's button fills the page with it, and the menu chooses the buttons", async ({
    page,
  }) => {
    const bar = page.getByRole("group", { name: "Windows" });
    await expect
      .poll(() => names(bar.getByRole("button")))
      .toEqual(["Split", "PDF", "Map", "Chat", "Notes", "Cards", "Choose windows"]);
    for (const name of ["PDF", "Map", "Chat", "Notes", "Cards"]) {
      await bar.getByRole("button", { name, exact: true }).click();
      await expect.poll(() => shown(page)).toEqual([name]);
      await expect.poll(() => names(checked(page))).toEqual([name]);
    }
    await layout(page, "Split");
    await expect.poll(() => shown(page)).toEqual(["Map", "PDF"]);

    await page.getByRole("button", { name: "Choose windows" }).click();
    const menu = page.getByTestId("windows-menu");
    await menu.getByLabel("Map", { exact: true }).uncheck();
    await expect.poll(() => shown(page)).toEqual(["PDF"]);
    await menu.getByLabel("Outline").check();
    await page.keyboard.press("Escape");
    await page.reload();
    await expect
      .poll(() => names(bar.getByRole("button")))
      .toEqual(["Split", "PDF", "Chat", "Notes", "Cards", "Outline", "Choose windows"]);
  });

  test("the header keeps its tabs and buttons apart at any width", async ({ page }) => {
    const tabs = Array.from({ length: 14 }, (_, i) => ({ id: `x${i}`, title: `Paper ${i}` }));
    await page.evaluate(
      (t) => localStorage.setItem("paprish.tabs", JSON.stringify(t)),
      [...tabs, { id: "p1", title: "A small paper" }],
    );
    await page.reload();
    const bar = page.getByRole("group", { name: "Windows" });
    const row = page.getByRole("tablist", { name: "Open tabs" });
    for (const width of [1280, 900, 640, 480]) {
      await page.setViewportSize({ width, height: 700 });
      const end = async (l: Locator) => {
        const b = await l.boundingBox();
        return b ? [b.x, b.x + b.width] : [-1, -1];
      };
      await expect
        .poll(async () => (await end(row))[1])
        .toBeLessThanOrEqual((await end(bar))[0] ?? 0);
      expect((await end(page.getByRole("button", { name: "Settings" })))[1]).toBeLessThanOrEqual(
        width,
      );
      await expect(row.getByRole("tab", { selected: true })).toBeInViewport({ ratio: 0.9 });
    }
  });

  test("a window's button is dragged to where the window should open", async ({ page }) => {
    const bar = page.getByRole("group", { name: "Windows" });
    const reader = page.getByTestId("reader");
    const box = await reader.boundingBox();
    if (!box) throw new Error("no PDF panel");
    const button = bar.getByRole("button", { name: "Notes", exact: true });

    await button.hover();
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height - 30, { steps: 6 });
    await page.mouse.move(box.x + box.width / 2, box.y + box.height - 20, { steps: 3 });
    await expect(page.locator(".dv-drop-target-selection").first()).toBeVisible();
    await page.mouse.up();
    const notes = page.getByRole("textbox", { name: "Notes on the paper" });
    await expect(notes).toBeVisible();
    expect((await notes.boundingBox())?.y ?? 0).toBeGreaterThan(box.y + box.height / 2);
    expect((await notes.boundingBox())?.x ?? 0).toBeGreaterThanOrEqual(box.x);

    // Dragging the button of an open window moves it, here to the left of the map.
    await button.dragTo(page.getByTestId("canvas"), { targetPosition: { x: 15, y: 300 } });
    await expect
      .poll(async () => (await notes.boundingBox())?.x ?? 9999)
      .toBeLessThan(await left(page, "Map"));
    expect((await shown(page)).sort()).toEqual(["Map", "Notes", "PDF"]);
  });

  test("a panel pops out into a window of its own, keeps working there, and comes back", async ({
    page,
  }) => {
    const [win] = await Promise.all([
      page.waitForEvent("popup"),
      page.getByRole("button", { name: "Pop Map out" }).click(),
    ]);
    await expect(win.getByTestId("canvas")).toBeVisible();
    expect(await win.evaluate(() => document.documentElement.dataset.theme)).toBe(
      await page.evaluate(() => document.documentElement.dataset.theme),
    );
    await expect(page.getByTestId("canvas")).toHaveCount(0);
    await expect(page.getByTestId("reader")).toBeVisible();

    await win.getByRole("button", { name: "Zoom in" }).click();
    expect(await win.evaluate(() => getComputedStyle(document.body).fontFamily)).toBe(
      await page.evaluate(() => getComputedStyle(document.body).fontFamily),
    );

    await page.getByRole("button", { name: "Close PDF" }).click();
    await expect(page.getByText("All panels are open in separate windows.")).toBeVisible();
    await page.reload();
    await expect(page.getByTestId("canvas")).toBeVisible();

    const [again] = await Promise.all([
      page.waitForEvent("popup"),
      page.getByRole("button", { name: "Pop Map out" }).click(),
    ]);
    await again.getByRole("button", { name: "Put Map back" }).click();
    await expect(page.getByTestId("canvas")).toBeVisible();
  });

  test("a popped-out PDF can be highlighted, commented on and cut from in its own window", async ({
    page,
  }) => {
    const api = await fakeApi(page, [paper({ graph_version: 2 })]);
    await page.goto("/p/p1");
    const [win] = await Promise.all([
      page.waitForEvent("popup"),
      page.getByRole("button", { name: "Pop PDF out" }).click(),
    ]);
    await expect(win.locator(".mark-map").first()).toBeVisible();
    // The pages are fitted to the new window's width first.
    await win.waitForTimeout(800);
    await selectLine(win, "Plain words");
    await win.getByRole("button", { name: "Comment", exact: true }).click();
    await win.getByRole("textbox", { name: "Comment" }).fill("From the other window");
    await win.getByRole("button", { name: "Close comment" }).click();
    await expect.poll(() => api.notes[0]?.comment).toBe("From the other window");
    expect(api.notes[0]?.quote).toContain("Plain words for the reader");

    const cutter = win.getByTestId("cutter");
    const cut = win.getByRole("button", { name: "Cut out part of a page" });
    await cut.click();
    await expect(cutter).toBeVisible();
    await win.keyboard.press("Escape");
    await expect(cutter).toHaveCount(0);
    await cut.click();
    const r = await line(win, "Plain words").boundingBox();
    if (!r) throw new Error("no such line");
    await win.mouse.move(r.x - 4, r.y - 4);
    await win.mouse.down();
    await win.mouse.move(r.x + 120, r.y + r.height + 30, { steps: 4 });
    await win.mouse.up();
    const menu = win.getByRole("dialog", { name: "The part you cut out" });
    await expect(menu).toBeInViewport();
    await win.screenshot({ path: ".cache/shots/popout-cut.png" });
    await win.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
  });
});

test.describe("asking about the paper", () => {
  let api: FakeApi;

  test.beforeEach(async ({ page }) => {
    api = await fakeApi(page, [paper({ graph_version: 2 })]);
    await page.goto("/p/p1");
    await expect(page.locator(".mark-map").first()).toBeVisible();
  });

  const chat = (page: Page) => page.getByRole("region", { name: "Ask about the paper" });
  const said = (page: Page, text: string) =>
    chat(page).getByRole("log").getByText(text, { exact: true });
  const ask = async (page: Page, question: string) => {
    await chat(page).getByRole("textbox", { name: "Your question" }).fill(question);
    await page.keyboard.press("Enter");
  };

  test("an answer cites the paper, opens the sentence and can be kept as a note", async ({
    page,
  }) => {
    await openWindow(page, "Chat");
    await expect(chat(page)).toBeVisible();
    await ask(page, "How fast is it?");

    const answer = chat(page).getByTestId("answer");
    await expect(answer).toContainText("It sorts quickly");
    await expect(answer).toContainText("small");
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await answer.hover();
    await answer.getByRole("button", { name: "Copy answer" }).click();
    await expect(answer.getByRole("button", { name: "Copied" })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      "It sorts quickly (p. 2).",
    );
    await expect(page.getByLabel("Page", { exact: true })).toHaveValue("1");
    await answer.getByRole("button", { name: "Source 1, page 2" }).click();
    await expect(page.getByLabel("Page", { exact: true })).toHaveValue("2");
    await expect(page.locator(".mark-focus").first()).toBeVisible();
    await expect(page.locator(".mark-focus")).toHaveCount(0, { timeout: 4000 });

    await answer.getByRole("button", { name: "Keep in my notes" }).click();
    await expect(answer.getByRole("status")).toHaveText("Kept in your notes");
    const notes = page.getByRole("textbox", { name: "Notes on the paper" });
    await expect(notes).toContainText("It sorts quickly (p. 2).");
    await expect(notes.locator(".note-quote")).toHaveCount(1);
    await expect(notes.locator(".note-quote")).toContainText("Page 2");
    await expect.poll(() => api.notebooks.p1?.text).toContain("It sorts quickly (p. 2).");
    expect(api.notes).toEqual([]);

    await page.reload();
    await expect(said(page, "How fast is it?")).toBeVisible();
    await page.getByRole("button", { name: "Delete this conversation" }).click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(
      chat(page).getByRole("button", { name: "How much faster is the new sort?" }),
    ).toBeVisible();
    expect(api.chat).toEqual([]);
    expect(api.chats).toEqual([]);
  });

  test("a picture from the web in an answer is never fetched, nor kept in the notes", async ({
    page,
  }) => {
    const fetched: string[] = [];
    await page.route("https://evil.test/**", (r) => {
      fetched.push(r.request().url());
      return r.abort();
    });
    api.reply =
      "It is fast. ![a chart](https://evil.test/x.png?q=text)\n\n![two][a]\n\n[a]: https://evil.test/y.png";
    await openWindow(page, "Chat");
    await ask(page, "How fast is it?");
    const answer = chat(page).getByTestId("answer");
    await expect(answer).toContainText("It is fast. a chart");
    await answer.hover();
    await answer.getByRole("button", { name: "Keep in my notes" }).click();
    const notes = page.getByRole("textbox", { name: "Notes on the paper" });
    await expect(notes).toContainText("a chart");
    await expect(notes.locator("img[src*=evil]")).toHaveCount(0);
    await page.waitForTimeout(500);
    expect(fetched).toEqual([]);
  });

  test("an answer shows the figure it points to, and clicking it opens that page", async ({
    page,
  }) => {
    api.reply = "The curve rises with input size [fig_0].";
    await openWindow(page, "Chat");
    await chat(page)
      .getByRole("textbox", { name: "Your question" })
      .fill("What does Figure 1 show?");
    await page.keyboard.press("Enter");

    const answer = chat(page).getByTestId("answer");
    await expect(answer.getByRole("img", { name: "Figure 1 from the paper" })).toBeVisible();
    await expect(answer).not.toContainText("Time against input size.");
    await expect(page.getByLabel("Page", { exact: true })).toHaveValue("1");
    await answer.getByRole("button", { name: "Open Figure 1 in the PDF" }).click();
    await expect(page.getByLabel("Page", { exact: true })).toHaveValue("2");
  });

  test("the question box is one line, grows with the text, scrolls past its cap and resizes from the top", async ({
    page,
  }) => {
    await openWindow(page, "Chat");
    const box = chat(page).getByRole("textbox", { name: "Your question" });
    const ask = chat(page).getByRole("button", { name: "Ask", exact: true });
    const height = async () => (await box.boundingBox())?.height ?? 0;
    const one = await height();
    await expect(ask).toHaveCount(0);
    await box.fill("x");
    const [b, a] = [await box.boundingBox(), await ask.boundingBox()];
    expect(
      Math.abs((b?.y ?? 0) + (b?.height ?? 0) - ((a?.y ?? 0) + (a?.height ?? 0))),
    ).toBeLessThan(8);
    expect(one).toBeLessThan(50);

    await box.fill("line\n".repeat(4));
    expect(await height()).toBeGreaterThan(one + 50);
    await expect(chat(page).getByRole("button", { name: "Talk hands-free" })).toHaveCount(0);
    await box.fill("");
    await box.evaluate((el) => {
      const pasted = new DataTransfer();
      pasted.setData("text/plain", "a long pasted sentence without breaks ".repeat(12));
      el.focus();
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: pasted, bubbles: true }));
    });
    await page.keyboard.insertText("a long pasted sentence without breaks ".repeat(12));
    const pasted = await height();
    expect(pasted).toBeGreaterThan(one + 40);
    expect(await box.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    expect(await box.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
    await box.fill("line\n".repeat(80));
    const capped = await height();
    expect(capped).toBeLessThanOrEqual((page.viewportSize()?.height ?? 0) * 0.4 + 1);
    expect(await box.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);

    await box.fill("");
    const grip = chat(page).getByRole("separator", { name: "Resize the question box" });
    await grip.focus();
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    const dragged = await height();
    expect(dragged).toBeGreaterThan(one + 40);
    await page.keyboard.press("ArrowDown");
    expect(await height()).toBeLessThan(dragged - 20);
    await page.keyboard.press("ArrowUp");
    expect(await height()).toBeCloseTo(dragged, -1);
    await box.fill("line\n".repeat(10));
    expect(await height()).toBeGreaterThan(dragged + 40);
    await box.fill("");
    expect(await height()).toBeGreaterThan(dragged - 2);
    await grip.dblclick();
    expect(await height()).toBeLessThan(one + 2);
  });

  test("settings and the theme are in the bar on a paper page too", async ({ page }) => {
    await expect(page.getByRole("button", { name: /^Theme:/ })).toBeVisible();
    const settings = page.getByRole("button", { name: "Settings", exact: true });
    await settings.click();
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await expect(settings).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("tab", { name: "Settings" })).toHaveCount(0);
    await settings.click();
    await expect(page).toHaveURL(/\/p\/p1$/);
  });

  test("one menu under the question offers local, own-key and agent models", async ({ page }) => {
    api.status.choices.push(
      { ref: "openai:gpt-6", name: "GPT-6", provider: "OpenAI", local: false },
      { ref: "opencode:agent", name: "OpenCode", provider: "Agent", local: true, agent: true },
    );
    api.agents = [
      { id: "opencode", preset: "opencode", label: "OpenCode", command: "opencode acp" },
    ];
    await openWindow(page, "Chat");

    await chat(page).getByRole("button", { name: "Chat model: small" }).click();
    const menu = page.getByRole("dialog", { name: "Chat model" });
    await expect(menu.getByRole("searchbox", { name: "Find a model" })).toBeFocused();
    await expect(menu.getByText("The model that builds maps")).toHaveCount(0);
    await expect(menu.getByRole("button", { name: "small", exact: true })).toHaveAttribute(
      "aria-current",
      "true",
    );
    await expect(
      menu.getByRole("region", { name: "Local" }).locator("button:not([aria-expanded])"),
    ).toHaveText(["small", "large"]);
    await expect(menu.getByRole("region", { name: "OpenAI" })).toContainText("GPT-6");
    const local = menu.getByRole("region", { name: "Local" });
    await local.getByRole("button", { expanded: true }).click();
    await expect(local.getByRole("button", { name: "small" })).toHaveCount(0);
    await local.getByRole("button", { expanded: false }).click();
    await expect(local.getByRole("button", { name: "small" })).toBeVisible();
    const agent = menu.getByRole("region", { name: "OpenCode" });
    await expect(agent.getByRole("button", { name: "Free" })).toHaveCount(0);
    await agent.getByRole("button", { expanded: false }).click();
    await expect(agent.getByRole("button", { name: "Free" })).toBeVisible();
    await expect(agent.getByText(/default/i)).toHaveCount(0);
    await agent.getByRole("button", { name: "Qwen3 VL" }).click();
    await expect(menu).toBeHidden();
    expect(api.status.chat_model).toBe("opencode:ollama/qwen3vl:latest");
    const button = chat(page).getByRole("button", { name: /^Chat model/ });
    await expect(button).toHaveText("Qwen3 VL");
    await expect(button).toHaveAccessibleName("Chat model: OpenCode · Qwen3 VL");
    const logo = button.locator("[aria-hidden]").first();
    const drawn = () => logo.evaluate((el) => getComputedStyle(el).maskImage);
    expect(await drawn()).toContain("ollama.svg");

    // A model whose name gives no maker shows the agent's own logo, not a letter.
    await button.click();
    await agent.getByRole("button", { name: "Big Pickle" }).click();
    await expect(button).toHaveText("Big Pickle");
    expect(await drawn()).toContain("opencode.svg");

    await button.click();
    await expect(agent.getByRole("button", { expanded: true })).toBeVisible();
    await agent.getByRole("button", { expanded: true }).click();
    await menu.getByRole("searchbox", { name: "Find a model" }).fill("qwen");
    await expect(agent.getByRole("button", { name: "Qwen3 VL" })).toBeVisible();
    await menu.getByRole("searchbox", { name: "Find a model" }).fill("gpt");
    await expect(menu.getByRole("region")).toHaveCount(1);
    await menu.getByRole("button", { name: "GPT-6" }).click();
    expect(api.status.chat_model).toBe("openai:gpt-6");
    await expect(button).toHaveText("GPT-6");

    await button.click();
    await menu.getByRole("button", { name: "Model settings" }).click();
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();

    api.status.chat_model = "local:large";
    await page.getByRole("tab", { name: "A small paper" }).click();
    await expect(button).toHaveText("large");
  });

  test("a new model from an agent is marked until its list is opened", async ({ page }) => {
    api.status.choices.push({
      ref: "opencode:agent",
      name: "OpenCode",
      provider: "Agent",
      local: true,
      agent: true,
    });
    api.moreModels = ["Nova"];
    api.newModels = ["nova"];
    await openWindow(page, "Chat");
    const button = chat(page).getByRole("button", { name: /^Chat model/ });
    await expect(button).toHaveAccessibleName("Chat model: small, new models");
    await button.click();
    const menu = page.getByRole("dialog", { name: "Chat model" });
    const agent = menu.getByRole("region", { name: "OpenCode" });
    await expect(agent).toContainText("1 new");
    await agent.getByRole("button", { expanded: false }).click();
    await expect(agent.getByRole("button", { name: "Nova" })).toContainText("New");
    await page.keyboard.press("Escape");
    await expect(button).toHaveAccessibleName("Chat model: small");
    expect(api.newModels).toEqual([]);
    await button.click();
    await expect(agent.getByRole("button", { name: "Nova" })).not.toContainText("New");
  });

  test("an agent's long list of models scrolls in its own box, open at the chosen one", async ({
    page,
  }) => {
    api.status.choices.push({
      ref: "opencode:agent",
      name: "OpenCode",
      provider: "Agent",
      local: true,
      agent: true,
    });
    api.moreModels = Array.from({ length: 100 }, (_, i) => `Model-${i}`);
    api.status.chat_model = "opencode:model-60";
    await openWindow(page, "Chat");
    await chat(page)
      .getByRole("button", { name: /^Chat model/ })
      .click();
    const menu = page.getByRole("dialog", { name: "Chat model" });
    const agent = menu.getByRole("region", { name: "OpenCode" });
    await expect(agent.getByRole("button", { name: "Model-60" })).toBeInViewport({ ratio: 1 });
    expect((await agent.boundingBox())?.height).toBeLessThan(300);

    await menu.getByRole("searchbox", { name: "Find a model" }).fill("model-9");
    await expect(agent.getByRole("button", { name: "Model-9", exact: true })).toBeInViewport();
  });

  test("the latest answer keeps its actions in view; earlier ones show them when pointed at", async ({
    page,
  }) => {
    await openWindow(page, "Chat");
    const box = chat(page).getByRole("textbox", { name: "Your question" });
    await box.fill("How fast is it?");
    await page.keyboard.press("Enter");
    const answers = chat(page).getByTestId("answer");
    await expect(answers.first()).toContainText("It sorts quickly");
    const actionsOf = (i: number) =>
      answers.nth(i).getByRole("button", { name: "Keep in my notes" }).locator("xpath=..");
    await page.mouse.move(0, 0);
    await expect(actionsOf(0)).toHaveCSS("opacity", "1");
    await box.fill("And again?");
    await page.keyboard.press("Enter");
    await expect(answers).toHaveCount(2);
    await page.mouse.move(0, 0);
    await expect(actionsOf(0)).toHaveCSS("opacity", "0");
    await expect(actionsOf(1)).toHaveCSS("opacity", "1");
    await answers.first().hover();
    await expect(actionsOf(0)).toHaveCSS("opacity", "1");
  });

  test("far up a long conversation, a button brings back the latest", async ({ page }) => {
    api.reply = Array.from(
      { length: 40 },
      (_, i) => `Paragraph ${i + 1} says it sorts quickly.`,
    ).join("\n\n");
    await openWindow(page, "Chat");
    await ask(page, "How fast is it?");
    await expect(chat(page).getByTestId("answer")).toContainText("Paragraph 40");
    const latest = chat(page).getByRole("button", { name: "Go to the latest" });
    await expect(latest).toHaveCount(0);
    const copy = chat(page).getByRole("button", { name: "Copy answer" });
    const form = await chat(page).locator("form").boundingBox();
    const row = await copy.boundingBox();
    expect(row && form && row.y + row.height).toBeLessThan(form?.y ?? 0);
    await chat(page)
      .getByRole("log")
      .evaluate((el) => el.scrollTo({ top: 0 }));
    await latest.click();
    await expect(latest).toHaveCount(0);
    await expect(copy).toBeInViewport();
  });

  test("an answer renders markdown: headings, code, checklists and tables, with its citations", async ({
    page,
  }) => {
    api.reply = [
      "## Steps",
      "",
      "- [x] Read the method [s0007]",
      "- [ ] Run the code",
      "",
      "```python",
      "def sort(xs):",
      "    return sorted(xs)",
      "```",
      "",
      "| Model | Speed |",
      "| --- | --- |",
      "| Ours | **fast** |",
    ].join("\n");
    await openWindow(page, "Chat");
    await ask(page, "How do I run it?");
    const answer = chat(page).getByTestId("answer");
    await expect(answer.getByRole("heading", { name: "Steps" })).toBeVisible();
    await expect(answer.getByRole("checkbox")).toHaveCount(2);
    await expect(answer.getByRole("checkbox").first()).toBeChecked();
    await expect(answer.getByRole("button", { name: "Source 1, page 2" })).toBeVisible();
    await expect(answer.locator("pre code")).toContainText("return sorted(xs)");
    await expect(answer.locator("pre .hljs-keyword").first()).toHaveText("def");
    await expect(answer.getByRole("cell", { name: "fast" })).toBeVisible();
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await answer.getByRole("button", { name: "Copy code" }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      "def sort(xs):\n    return sorted(xs)",
    );
  });

  test("each conversation is kept, and a new one starts empty", async ({ page }) => {
    await openWindow(page, "Chat");
    const box = chat(page).getByRole("textbox", { name: "Your question" });
    await box.fill("How fast is it?");
    await page.keyboard.press("Enter");
    await expect(chat(page).getByTestId("answer")).toContainText("It sorts quickly");

    await page.getByRole("button", { name: "New conversation" }).click();
    await expect(chat(page).getByTestId("answer")).toHaveCount(0);
    await box.fill("What does it cost?");
    await page.keyboard.press("Enter");
    await expect(chat(page).getByTestId("answer")).toHaveCount(1);
    expect(api.asked.at(-1)).toMatchObject({ question: "What does it cost?", chat_id: null });

    await page.getByRole("button", { name: "What does it cost?", exact: true }).click();
    const list = page.getByRole("dialog", { name: "Conversations" });
    await expect(list.getByRole("listitem")).toHaveText(
      ["What does it cost?", "How fast is it?"].map((t) => new RegExp(t)),
    );
    await list.getByRole("button", { name: /^How fast is it/ }).click();
    await expect(said(page, "How fast is it?")).toBeVisible();
    await expect(said(page, "What does it cost?")).toHaveCount(0);
    await box.fill("And memory?");
    await page.keyboard.press("Enter");
    await expect(chat(page).getByTestId("answer")).toHaveCount(2);
    expect(api.asked.at(-1)).toMatchObject({ chat_id: "c1" });
  });

  test("an answer's cited sentences become highlights in one click, once", async ({ page }) => {
    await openWindow(page, "Chat");
    await ask(page, "How fast is it?");
    const answer = chat(page).getByTestId("answer");
    await expect(answer).toContainText("It sorts quickly");
    const before = await page.locator(".mark-own").count();
    await answer.hover();
    await answer.getByRole("button", { name: "Highlight the cited sentence" }).click();
    await expect(answer.getByRole("status")).toHaveText("Highlighted 1 sentence");
    expect(api.notes).toHaveLength(1);
    expect(api.notes[0]).toMatchObject({ kind: "highlight", page: 2, color: "yellow" });
    await expect(page.locator(".mark-own")).toHaveCount(before + 1);
    await expect(answer.getByRole("button", { name: /Highlight the cited/ })).toHaveCount(0);

    await ask(page, "And again?");
    const second = chat(page).getByTestId("answer").nth(1);
    await expect(second).toContainText("It sorts quickly");
    await second.hover();
    await second.getByRole("button", { name: "Highlight the cited sentence" }).click();
    await expect(second.getByRole("status")).toHaveText(
      "Every cited sentence was already highlighted",
    );
    expect(api.notes).toHaveLength(1);
  });

  test("answers and notes keep a readable line length on a wide page", async ({ page }) => {
    await page.setViewportSize({ width: 2400, height: 900 });
    await openWindow(page, "Chat");
    await ask(page, "How fast is it?");
    const answer = chat(page).getByTestId("answer");
    await expect(answer).toContainText("It sorts quickly");
    const log = await chat(page).getByRole("log").boundingBox();
    const text = await answer.boundingBox();
    expect(text?.width).toBeLessThanOrEqual(736);
    if (log && text && log.width > 800) expect(text.x).toBeGreaterThan(log.x + 20);

    await page
      .getByRole("group", { name: "Windows" })
      .getByRole("button", { name: "Notes", exact: true })
      .click();
    const notes = page.getByRole("textbox", { name: "Notes on the paper" });
    await notes.fill("A thought");
    const line = await notes.locator("p").first().boundingBox();
    expect(line?.width).toBeLessThanOrEqual(736);
    expect(Math.abs((line?.x ?? 0) + (line?.width ?? 0) / 2 - 1200)).toBeLessThan(12);
  });

  test("a conversation is renamed by double-clicking its name or from the list, and deleted from the list", async ({
    page,
  }) => {
    await openWindow(page, "Chat");
    await ask(page, "How fast is it?");
    await expect(chat(page).getByTestId("answer")).toContainText("It sorts quickly");
    await expect(page.getByRole("button", { name: "How fast is it?", exact: true })).toHaveCount(0);
    await page.getByTitle("Double-click to rename").dblclick();
    await page.getByRole("textbox", { name: "Conversation name" }).fill("Speed");
    await page.keyboard.press("Enter");
    await expect(page.getByTitle("Double-click to rename")).toHaveText("Speed");
    expect(api.chats[0]?.title).toBe("Speed");

    await page.getByRole("button", { name: "New conversation" }).click();
    await page.locator('[popovertarget^="chat-list"]').click();
    const list = page.getByRole("dialog", { name: "Conversations" });
    await list.getByRole("button", { name: "Rename Speed" }).click();
    await list.getByRole("textbox", { name: "Conversation name" }).fill("Quick");
    await page.keyboard.press("Enter");
    await expect(list.getByRole("button", { name: /^Quick/ })).toBeVisible();
    expect(api.chats[0]?.title).toBe("Quick");
    await page.keyboard.press("Escape");
    await expect(list).toBeHidden();

    await ask(page, "Is it stable?");
    await expect(chat(page).getByTestId("answer")).toContainText("It sorts quickly");
    await page.locator('[popovertarget^="chat-list"]').click();
    await list.getByRole("button", { name: "Delete Quick" }).click();
    await list.getByRole("button", { name: "Keep" }).click();
    await expect(list.getByRole("button", { name: /^Quick/ })).toBeVisible();
    await list.getByRole("button", { name: "Delete Quick" }).click();
    await list.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(list.getByRole("button", { name: /^Quick/ })).toHaveCount(0);
    expect(api.chats.map((c) => c.title)).toEqual(["Is it stable?"]);
    await expect(chat(page).getByTestId("answer")).toBeVisible();
  });

  test("an answer still being written when the page reloads arrives after it", async ({ page }) => {
    const at = "2026-01-01T00:00:00Z";
    api.chats = [{ id: "c9", paper_id: "p1", title: "How fast?", created_at: at, updated_at: at }];
    const base = { paper_id: "p1", chat_id: "c9", citations: [], created_at: at };
    api.chat = [
      { ...base, id: "q", role: "user", content: "How fast?" },
      { ...base, id: "a", role: "assistant", content: "", status: "writing" },
    ];
    api.writing = { chat: "c9", text: "It sorts", rest: " quickly [s0007]." };
    await page.reload();
    await openWindow(page, "Chat");
    const answer = chat(page).getByTestId("answer");
    await expect(answer).toContainText("It sorts quickly");
    await expect(chat(page).getByRole("button", { name: "Stop the answer" })).toHaveCount(0);
  });

  test("hovering or focusing a citation shows its sentence, and math is typeset", async ({
    page,
  }) => {
    api.reply = "Scores scale by $\\frac{1}{\\sqrt{d_k}}$ [s0007]. It cost $5 and $10.";
    await openWindow(page, "Chat");
    await ask(page, "Why scale?");

    const answer = chat(page).getByTestId("answer");
    await expect(answer.locator(".katex")).toHaveCount(1);
    await expect(answer).toContainText("It cost $5 and $10.");
    await expect(answer.locator(".katex-html")).toBeVisible();
    await expect(answer.locator(".katex math")).toHaveCount(1);

    const cite = answer.getByRole("button", { name: "Source 1, page 2" });
    await expect(cite).not.toHaveAttribute("title");
    const card = page.getByTestId("source-card");
    await cite.hover();
    await expect(card).toBeVisible();
    await expect(card).toContainText("Source 1, page 2");
    await expect(card.locator("blockquote")).not.toBeEmpty();
    await expect(cite).toHaveAttribute("aria-describedby", (await card.getAttribute("id")) ?? "");
    await page.mouse.move(0, 0);
    await expect(card).toHaveCount(0);

    await cite.focus();
    await expect(card).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(card).toHaveCount(0);
    await expect(chat(page)).toBeVisible();
  });

  test("the model's reasoning folds above its answer, and questions sit on the right", async ({
    page,
  }) => {
    api.thinking = "The reader asks about speed. Page 2 says sorting is quick.";
    await openWindow(page, "Chat");
    await ask(page, "How fast is it?");

    const answer = chat(page).getByTestId("answer");
    await expect(answer).toContainText("It sorts quickly");
    const fold = answer.getByRole("button", { name: "Thought before answering" });
    await expect(fold).toHaveAttribute("aria-expanded", "false");
    await expect(answer).not.toContainText("asks about speed");
    await fold.click();
    await expect(answer.getByTestId("thinking")).toContainText("Page 2 says sorting is quick.");

    const log = await chat(page).getByTestId("answer").boundingBox();
    const asked = await said(page, "How fast is it?").locator("..").boundingBox();
    if (!log || !asked) throw new Error("chat not laid out");
    expect(asked.x + asked.width).toBeCloseTo(log.x + log.width, -1);
    expect(asked.width).toBeLessThan(log.width * 0.9);

    await page.reload();
    await expect(
      chat(page).getByRole("button", { name: "Thought before answering" }),
    ).toBeVisible();
  });

  test("Explain on selected text asks about that passage", async ({ page }) => {
    await selectLine(page, "Plain words");
    await page.getByRole("button", { name: "Explain" }).click();
    await expect(chat(page).getByTestId("answer")).toContainText("It sorts quickly");
    expect(api.asked[0]).toMatchObject({
      question: "Explain this passage in plain words.",
      context_kind: "selection",
    });
    expect((api.asked[0] as { context: string }).context).toContain("Plain words for the reader");
    await expect(chat(page).getByText("Plain words for the reader")).toBeVisible();
  });

  test("Explain with the chat closed waits for the last conversation, then asks in it", async ({
    page,
  }) => {
    await openWindow(page, "Chat");
    await ask(page, "How fast is it?");
    await expect(chat(page).getByTestId("answer")).toHaveCount(1);
    await page.reload();
    await expect(chat(page).getByTestId("answer")).toHaveCount(1);
    await page.getByRole("button", { name: "Close Chat" }).click();
    let ready = () => {};
    const held = new Promise<void>((resolve) => {
      ready = resolve;
    });
    await page.route("**/papers/p1/chats/*", async (r) => {
      await held;
      await r.fallback();
    });
    await selectLine(page, "Plain words");
    await page.getByRole("button", { name: "Explain" }).click();
    await expect(chat(page)).toBeVisible();
    await page.waitForTimeout(500);
    expect(api.asked).toHaveLength(1);
    ready();
    await expect(chat(page).getByTestId("answer")).toHaveCount(2);
    expect(api.asked[1]).toMatchObject({ chat_id: "c1", context_kind: "selection" });
  });

  test("a box dragged around part of a page asks about it as a picture", async ({ page }) => {
    await page.getByRole("button", { name: "Cut out part of a page" }).click();
    await expect(page.getByTestId("cutter")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("cutter")).toHaveCount(0);
    await page.getByRole("button", { name: "Cut out part of a page" }).click();
    const r = await line(page, "Plain words").boundingBox();
    if (!r) throw new Error("no such line");
    await page.mouse.move(r.x - 4, r.y - 4);
    await page.mouse.down();
    await page.mouse.move(r.x + 120, r.y + r.height + 30, { steps: 4 });
    await page.mouse.up();
    await expect(page.getByTestId("cutter")).toHaveCount(0);
    const menu = page.getByRole("dialog", { name: "The part you cut out" });
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await page.getByRole("button", { name: "Cut out part of a page" }).click();
    await page.mouse.move(r.x - 4, r.y - 4);
    await page.mouse.down();
    await page.mouse.move(r.x + 120, r.y + r.height + 30, { steps: 4 });
    await page.mouse.up();
    await menu.getByRole("button", { name: "Ask in the chat" }).click();
    await expect(chat(page).getByText("the part of page 1 you cut out")).toBeVisible();
    const box = chat(page).getByRole("textbox", { name: "Your question" });
    await expect(box).toBeFocused();
    await box.fill("What does this say?");
    await box.press("Enter");
    await expect(chat(page).getByTestId("answer")).toContainText("It sorts quickly");
    const asked = api.asked[0] as { context_kind: string; context: string; image: string };
    expect(asked).toMatchObject({ context_kind: "picture", context: "page 1" });
    await expect(chat(page).getByRole("log").locator('img[src^="data:image/png"]')).toBeVisible();
    expect(asked.image).toMatch(/^data:image\/png;base64,/);
    // Large enough to hold the words, not a blank or whole-page grab.
    const size = await page.evaluate(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      return [img.width, img.height];
    }, asked.image);
    const [width = 0, height = 0] = size;
    expect(width).toBeGreaterThan(100);
    expect(height).toBeGreaterThan(20);
    expect(height).toBeLessThan(width);
  });

  test("a question can be copied or edited, and the latest answer asked again", async ({
    page,
  }) => {
    await openWindow(page, "Chat");
    const box = chat(page).getByRole("textbox", { name: "Your question", exact: true });
    await box.fill("How fast is it?");
    await box.press("Enter");
    await expect(chat(page).getByTestId("answer")).toHaveCount(1);
    await box.fill("Any cost?");
    await box.press("Enter");
    await expect(chat(page).getByTestId("answer")).toHaveCount(2);

    await said(page, "How fast is it?").hover();
    await expect(chat(page).getByRole("button", { name: "Copy question" }).first()).toBeVisible();
    await chat(page).getByRole("button", { name: "Edit question" }).first().click();
    const edit = chat(page).getByRole("textbox", { name: "Edit your question" });
    await box.click();
    await expect(edit).toHaveCount(0);
    await said(page, "How fast is it?").hover();
    await chat(page).getByRole("button", { name: "Edit question" }).first().click();
    await edit.fill("How quick is it?");
    await line(page, "Plain words").click();
    await expect(edit).toHaveValue("How quick is it?");
    await edit.press("Enter");
    await expect(said(page, "How quick is it?")).toBeVisible();
    await expect(said(page, "Any cost?")).toHaveCount(0);
    await expect(chat(page).getByTestId("answer")).toHaveCount(1);
    expect(api.asked.at(-1)).toMatchObject({ question: "How quick is it?" });
    expect((api.asked.at(-1) as { chat_id: string }).chat_id).toBeTruthy();

    const asked = api.asked.length;
    await chat(page).getByTestId("answer").hover();
    await chat(page).getByRole("button", { name: "Answer again" }).click();
    await expect.poll(() => api.asked.length).toBe(asked + 1);
    expect(api.asked.at(-1)).toMatchObject({ question: "How quick is it?" });
    await expect(chat(page).getByTestId("answer")).toHaveCount(1);
    await expect(said(page, "How quick is it?")).toHaveCount(1);
  });

  test("a failed answer says why, gives the question back, and asked again starts a new conversation", async ({
    page,
  }) => {
    api.reply = { error: "The model couldn't answer: offline" };
    await openWindow(page, "Chat");
    await chat(page).getByRole("button", { name: "What does it cost in memory?" }).click();
    await expect(chat(page).getByRole("alert")).toHaveText("The model couldn't answer: offline");
    await expect(chat(page).getByRole("textbox", { name: "Your question" })).toHaveValue(
      "What does it cost in memory?",
    );
    await expect(chat(page).getByTestId("answer")).toHaveCount(0);
    expect(api.chats).toEqual([]);

    api.reply = "It sorts quickly [s0007].";
    await chat(page).getByRole("textbox", { name: "Your question" }).press("Enter");
    await expect(chat(page).getByTestId("answer")).toContainText("It sorts quickly");
    expect(api.asked.at(-1)).toMatchObject({
      question: "What does it cost in memory?",
      chat_id: null,
    });
    expect(api.chats).toMatchObject([{ title: "What does it cost in memory?" }]);
  });
});

test("a narrow map shows its view buttons as icons that keep their names", async ({ page }) => {
  await fakeApi(page, [paper({ graph_version: 2 })]);
  await page.goto("/p/p1");
  await expect(page.locator(".mark-map").first()).toBeVisible();
  const views = page.getByTestId("views");
  await expect(views.getByText("Citations", { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 900, height: 800 });
  await expect(views.getByText("Citations", { exact: true })).toBeHidden();
  const citations = views.getByRole("button", { name: "Citations" });
  await expect(citations).toBeVisible();
  expect((await citations.boundingBox())?.width).toBeLessThan(40);
});

test("switching between paper tabs keeps each paper as it was, with its own selection", async ({
  page,
}) => {
  await fakeApi(page, [
    paper({ graph_version: 2 }),
    paper({ id: "p2", title: "Second", graph_version: 2 }),
  ]);
  await page.goto("/p/p2");
  await expect(page.locator(".mark-map").first()).toBeVisible();
  await page.goto("/p/p1");
  await expect(page.locator(".mark-map").first()).toBeVisible();
  const shown = (page: Page) => page.locator(".page-enter.z-1");
  const pageBox = (page: Page) => shown(page).getByLabel("Page", { exact: true });

  await openWindow(page, "Outline", "left");
  await shown(page).getByTestId("outline").getByRole("treeitem").nth(1).click();
  await pageBox(page).fill("2");
  await page.keyboard.press("Enter");
  await expect(pageBox(page)).toHaveValue("2");
  const picked = await shown(page)
    .locator('[role=treeitem][aria-selected="true"]')
    .getAttribute("data-id");

  await page.getByRole("tab", { name: /Second/ }).click();
  await expect(shown(page).locator(".mark-map").first()).toBeVisible();
  await expect(shown(page).locator('[role=treeitem][aria-selected="true"]')).toHaveCount(0);
  await expect(page.locator(".page-enter")).toHaveCount(2);

  await page.getByRole("tab", { name: /A small paper/ }).click();
  await expect(shown(page).locator(`[data-id="${picked}"]`)).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(pageBox(page)).toHaveValue("2");
  await expect(page).toHaveTitle(/A small paper/);
});

test("a finished map still loading says it is opening, not that the paper is being prepared", async ({
  page,
}) => {
  await fakeApi(page, [paper({ graph_version: 2 })]);
  await page.route("**/papers/p1/graph*", async (route) => {
    await new Promise((done) => setTimeout(done, 1500));
    await route.fallback();
  });
  await page.goto("/p/p1");
  await expect(page.getByText("Opening the map")).toBeVisible();
  await expect(page.getByText("Getting your paper ready")).toHaveCount(0);
  await expect(page.locator(".mark-map").first()).toBeVisible();
});

test("the library shows how far a paper was just read", async ({ page }) => {
  await fakeApi(page, [paper()]);
  await page.goto("/");
  const row = page.locator('[data-page="library"]');
  await row.getByText("A small paper").first().dblclick();
  await expect(page).toHaveURL(/\/p\/p1$/);
  await expect(line(page, "faster sorting")).toBeVisible();
  await page.getByLabel("Page", { exact: true }).fill("2");
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Page", { exact: true })).toHaveValue("2");
  await page.getByRole("link", { name: "paprish" }).click();
  await expect(row.getByRole("progressbar", { name: "Read to the end" })).toBeVisible();
});

test("the library stays as it was behind a paper tab", async ({ page }) => {
  await fakeApi(page, [paper({ graph_version: 2 }), paper({ id: "p2", title: "Second" })]);
  await page.goto("/");
  await page.getByRole("searchbox", { name: "Find a paper" }).fill("Second");
  await page.getByTestId("paper-table").locator("tbody tr").first().dblclick();
  await expect(page).toHaveURL(/\/p\/p2$/);
  await page.getByRole("link", { name: "paprish" }).click();
  await expect(page.getByRole("searchbox", { name: "Find a paper" })).toHaveValue("Second");
  await expect(page).toHaveTitle("Paprish");
});

test("the paper's own terms show at once and the model's join them while the map builds", async ({
  page,
}) => {
  const building = { stage: "extracting" as const, percent: 40, message: "Read 2 of 5 parts" };
  const api = await fakeApi(page, [
    paper({ graph_version: null, status: "extracting", job_id: "j", progress: building }),
  ]);
  const own: Term = {
    term: "Sorting",
    forms: ["sorting"],
    meaning: "Sorting is slow in practice.",
    sentence_id: "s1",
  };
  api.glossary = { model: "rules", terms: [own] };
  await page.goto("/p/p1");
  await page.getByRole("button", { name: "Terms" }).click();
  const panel = page.getByRole("complementary", { name: "Reader panel" });
  await expect(panel.getByText("Sorting is slow in practice.")).toHaveCount(0);
  await panel.getByRole("button", { name: "Sorting" }).click();
  await expect(panel.getByText("Sorting is slow in practice.")).toBeVisible();

  const added: Term = {
    term: "Memory",
    forms: ["memory"],
    meaning: "Space a program uses.",
    sentence_id: null,
  };
  api.glossary = { model: "rules + local:small", terms: [own, added] };
  for (const p of api.papers)
    p.progress = { stage: "verifying", percent: 88, message: "Checking every point" };
  await panel.getByRole("button", { name: "Memory" }).click({ timeout: 15000 });
  await expect(panel.getByText("Space a program uses.")).toBeVisible();
  await panel.getByLabel("Find a term").fill("sort");
  await expect(panel.getByRole("button", { name: "Memory" })).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Sorting" })).toBeVisible();
});

test("a draft map can be read while it is checked, and fills in when the checks finish", async ({
  page,
}) => {
  const checking = { stage: "verifying" as const, percent: 88, message: "Checking every point" };
  const api = await fakeApi(page, [
    paper({ graph_version: 1, status: "verifying", job_id: "j", progress: checking }),
  ]);
  api.draft = true;
  await page.goto("/p/p1");
  await expect(page.getByTestId("canvas")).toBeVisible();
  const root = () =>
    page.evaluate(() => {
      const index = (window as unknown as import("@/features/map/testHook").HookWindow).__paprish
        ?.index;
      return index?.byId.get(index.graph.root_id)?.label;
    });
  await expect.poll(root).toBe("Draft Map version 1");

  api.draft = false;
  for (const p of api.papers) Object.assign(p, { status: "ready", job_id: null, progress: null });
  await expect.poll(root, { timeout: 15000 }).toBe("Map version 1");
});

test("the PDF shows two pages side by side, and keeps that choice", async ({ page }) => {
  await fakeApi(page, [paper({ graph_version: 2 })]);
  await page.goto("/p/p1");
  const pages = page.locator(".pdfViewer .page");
  await expect(pages).toHaveCount(2);
  const tops = () =>
    pages.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
  const two = page.getByRole("button", { name: "Two pages side by side" });

  await two.click();
  await expect(two).toHaveAttribute("aria-pressed", "true");
  await expect.poll(async () => new Set(await tops()).size).toBe(1);

  await page.reload();
  await expect(pages).toHaveCount(2);
  await expect(two).toHaveAttribute("aria-pressed", "true");
  await expect.poll(async () => new Set(await tops()).size).toBe(1);

  await two.click();
  await expect.poll(async () => new Set(await tops()).size).toBe(2);
});

test("in the desktop app the window buttons' group never moves the window", async ({ page }) => {
  await fakeApi(page, [paper({ graph_version: 2 })]);
  await page.addInitScript(() => {
    Object.assign(window, {
      paprish: {
        api: "http://localhost:8000",
        desktop: true,
        platform: "linux",
        titleBar: () => {},
        onUpdate: () => () => {},
        applyUpdate: () => {},
      },
    });
  });
  await page.goto("/p/p1");
  const group = page.getByRole("group", { name: "Windows" });
  const region = (l: Locator) =>
    l.evaluate((el) => getComputedStyle(el).getPropertyValue("-webkit-app-region"));
  await expect.poll(() => region(page.getByRole("banner"))).toBe("drag");
  expect(await region(group)).toBe("no-drag");
  expect(await region(group.getByRole("button", { name: "Map", exact: true }))).toBe("no-drag");
});

test("paper tabs work like a browser's: close, reorder and their own menu, never the window's", async ({
  page,
}) => {
  await fakeApi(page, [
    paper({ graph_version: 2 }),
    paper({ id: "a1", title: "Alpha" }),
    paper({ id: "b2", title: "Beta" }),
  ]);
  await page.addInitScript(() => {
    Object.assign(window, {
      paprish: {
        api: "http://localhost:8000",
        desktop: true,
        platform: "linux",
        titleBar: () => {},
        onUpdate: () => () => {},
        applyUpdate: () => {},
      },
    });
    localStorage.setItem(
      "paprish.tabs",
      JSON.stringify([
        { id: "a1", title: "Alpha" },
        { id: "b2", title: "Beta" },
        { id: "p1", title: "A small paper" },
      ]),
    );
  });
  await page.goto("/p/p1");
  const row = page.getByRole("tablist", { name: "Open tabs" });
  const names = () => row.getByRole("tab").allInnerTexts();
  await expect.poll(names).toEqual(["Alpha", "Beta", "A small paper"]);

  const region = (l: Locator) =>
    l.evaluate((el) => getComputedStyle(el).getPropertyValue("-webkit-app-region"));
  expect(await region(row)).toBe("drag");
  const alpha = row.locator('[data-tab="/p/a1"]');
  expect(await region(alpha)).toBe("no-drag");
  const close = alpha.locator("[data-close]");
  expect(await region(close)).toBe("no-drag");
  await expect(close).toBeVisible();

  // Dragged past the end, Alpha goes last: the end tab gives way though Alpha can only cover it.
  const a = await alpha.boundingBox();
  const b = await row.locator('[data-tab="/p/b2"]').boundingBox();
  if (!a || !b) throw new Error("no tabs");
  await page.mouse.move(a.x + 20, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * 3, b.y + b.height / 2, { steps: 12 });
  // Held, Alpha follows the pointer and Beta makes room; the order changes only on release.
  expect((await alpha.boundingBox())?.x).toBeGreaterThan(b.x - 1);
  await expect
    .poll(async () => (await row.locator('[data-tab="/p/b2"]').boundingBox())?.x)
    .toBeLessThan(b.x - 10);
  expect(await names()).toEqual(["Alpha", "Beta", "A small paper"]);
  await page.mouse.up();
  await expect.poll(names).toEqual(["Beta", "A small paper", "Alpha"]);
  await expect(row.getByRole("tab", { selected: true })).toHaveText("A small paper");
  await row.getByRole("tab", { selected: true }).focus();
  await page.keyboard.press("Control+Shift+ArrowLeft");
  await expect.poll(names).toEqual(["A small paper", "Beta", "Alpha"]);

  await row.locator('[data-tab="/p/b2"]').click({ button: "right" });
  await page.getByRole("menuitem", { name: "Close other tabs" }).click();
  await expect.poll(names).toEqual(["Beta"]);
  await expect(row.getByRole("tab", { selected: true })).toHaveText("Beta");
  await row.locator('[data-tab="/p/b2"] [data-close]').click();
  await expect(row).toHaveCount(0);
});
