import { expect, type Page, test } from "@playwright/test";
import type { DocModel } from "@/types/docmodel";
import { fakeApi, paper } from "./fakeApi";
import { fakeSpeech, probe } from "./helpers";

// Matches the lines of the fake PDF: 12 pt text on a 14 pt grid.
const line = (n: number, page = 1) => ({ page, x0: 72, y0: 81 + 14 * n, x1: 330, y1: 95 + 14 * n });
const sentence = (id: string, text: string, section: string, box: ReturnType<typeof line>) => ({
  id,
  text,
  section,
  page: box.page,
  bboxes: [box],
});

const doc: DocModel = {
  parser: "grobid",
  pages: [1, 2].map((n) => ({ n, width: 612, height: 792 })),
  sentences: [
    sentence("s0001", "We present a faster sorting method today.", "1 Introduction", line(0)),
    sentence("s0002", "Sorting was studied before [1] at length.", "1 Introduction", line(1)),
    sentence("s0003", "Plain words for the reader to select.", "1 Introduction", line(2)),
    sentence("s0004", "The second page has a result.", "References", line(0, 2)),
  ],
};

async function open(page: Page, voice = true) {
  await fakeApi(page, [paper({ graph_version: 2 })]);
  await page.route("http://localhost:8000/papers/p1/document", (r) => r.fulfill({ json: doc }));
  const speech = await fakeSpeech(page, true, voice);
  await page.goto("/p/p1");
  await expect(page.locator(".textLayer").first()).toContainText("faster sorting");
  return speech;
}

const tools = (page: Page) => page.getByRole("toolbar", { name: "PDF tools" });

test("the paper is read aloud from the top, sentence by sentence, without citations or references", async ({
  page,
}) => {
  const { read } = await open(page);
  await tools(page).getByRole("button", { name: "Read aloud from here" }).click();
  const stop = tools(page).getByRole("button", { name: "Stop reading aloud" });
  await expect(stop).toBeVisible();
  await expect(page.locator(".mark-spoken")).toHaveCount(1);
  await expect
    .poll(() => read)
    .toEqual([
      "We present a faster sorting method today.",
      "Sorting was studied before at length.",
    ]);
  await stop.click();
  await expect(page.locator(".mark-spoken")).toHaveCount(0);
  await expect(tools(page).getByRole("button", { name: "Read aloud from here" })).toBeVisible();
});

test("the player stays above the PDF's highlights and layers", async ({ page }) => {
  await open(page);
  await tools(page).getByRole("button", { name: "Read aloud from here" }).click();
  const player = page.getByRole("toolbar", { name: "Reading aloud" });
  await expect(player).toBeVisible();
  // As PDF.js and the marks do: a layer with its own z-index and blend mode, under the player.
  await page.locator(".pdfViewer").evaluate((viewer) => {
    const layer = document.createElement("div");
    layer.className = "test-layer";
    layer.style.cssText =
      "position:fixed;inset:0;z-index:1000;mix-blend-mode:multiply;background:red";
    viewer.append(layer);
  });
  const box = await player.boundingBox();
  if (!box) throw new Error("no player");
  const top = await page.evaluate(
    ({ x, y }) =>
      document.elementFromPoint(x, y)?.closest("[role=toolbar]")?.getAttribute("aria-label"),
    { x: box.x + box.width / 2, y: box.y + box.height / 2 },
  );
  expect(top).toBe("Reading aloud");
});

test("the player steps, pauses and changes speed, and the speed is kept", async ({ page }) => {
  const { read, speeds } = await open(page);
  await tools(page).getByRole("button", { name: "Read aloud from here" }).click();
  const player = page.getByRole("toolbar", { name: "Reading aloud" });
  const spoken = page.locator(".mark-spoken");
  await expect(spoken).toHaveCount(1);
  const centre = async (box: Promise<{ x: number; width: number } | null>) => {
    const b = await box;
    return b ? b.x + b.width / 2 : -1;
  };
  // Centred on the pages, not on the reader with its rails and sidebar.
  await page.getByRole("button", { name: "Outline", exact: true }).click();
  await expect
    .poll(
      async () =>
        Math.abs(
          (await centre(player.boundingBox())) -
            (await centre(page.locator(".pdf-scroll").boundingBox())),
        ),
      { timeout: 3000 },
    )
    .toBeLessThan(2);
  const first = await spoken.boundingBox();

  await player.getByRole("button", { name: "Next sentence" }).click();
  await expect.poll(() => read).toContain("Plain words for the reader to select.");
  await expect.poll(async () => (await spoken.boundingBox())?.y).toBeGreaterThan(first?.y ?? 0);
  await player.getByRole("button", { name: "Previous sentence" }).click();
  await expect.poll(async () => (await spoken.boundingBox())?.y).toBe(first?.y);

  await player.getByRole("button", { name: "Pause reading" }).click();
  await expect(player.getByRole("button", { name: "Go on reading" })).toBeVisible();
  await player.getByRole("button", { name: "Go on reading" }).click();
  await expect(player.getByRole("button", { name: "Pause reading" })).toBeVisible();

  await player.getByRole("combobox", { name: "Reading speed" }).selectOption("1.5");
  await expect.poll(() => speeds.at(-1)).toBe(1.5);
  await player.getByRole("button", { name: "Stop reading aloud" }).click();
  await expect(player).toHaveCount(0);
  await expect(spoken).toHaveCount(0);

  await page.reload();
  await expect(page.locator(".textLayer").first()).toContainText("faster sorting");
  await tools(page).getByRole("button", { name: "Read aloud from here" }).click();
  await expect(player.getByRole("combobox", { name: "Reading speed" })).toHaveValue("1.5");
});

test("the tab shows a speaker while its paper is read, and the player goes back to the words", async ({
  page,
}) => {
  await open(page);
  const tab = page.getByRole("tab", { name: /reading aloud/ });
  await expect(tab).toHaveCount(0);
  await tools(page).getByRole("button", { name: "Read aloud from here" }).click();
  const player = page.getByRole("toolbar", { name: "Reading aloud" });
  await expect(page.locator(".mark-spoken")).toHaveCount(1);
  await expect(tab).toBeVisible();
  await player.getByRole("button", { name: "Pause reading" }).click();
  await expect(tab).toHaveCount(0);

  const top = () => page.locator(".pdf-scroll").evaluate((el) => el.scrollTop);
  await page.locator(".pdf-scroll").evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await expect.poll(top).toBeGreaterThan(300);
  await player.getByRole("button", { name: "Go to the sentence being read" }).click();
  await expect.poll(top).toBeLessThan(50);
  await expect(page.locator(".mark-spoken")).toBeInViewport();
});

test("the device's media keys pause, go on, step and stop the voice", async ({ page }) => {
  await page.addInitScript(() => {
    const keys: Record<string, (() => void) | null> = {};
    Object.assign(window, { keys });
    navigator.mediaSession.setActionHandler = (action, handler) => {
      keys[action] = handler as (() => void) | null;
    };
  });
  const press = (key: string) =>
    page.evaluate(
      (k) => (window as unknown as { keys: Record<string, (() => void) | null> }).keys[k]?.(),
      key,
    );
  const state = () => page.evaluate(() => navigator.mediaSession.playbackState);
  const { read } = await open(page);
  expect(await state()).toBe("none");
  await tools(page).getByRole("button", { name: "Read aloud from here" }).click();
  const player = page.getByRole("toolbar", { name: "Reading aloud" });
  await expect(page.locator(".mark-spoken")).toHaveCount(1);
  expect(await state()).toBe("playing");

  await press("pause");
  await expect(player.getByRole("button", { name: "Go on reading" })).toBeVisible();
  expect(await state()).toBe("paused");
  await press("play");
  await expect(player.getByRole("button", { name: "Pause reading" })).toBeVisible();
  await press("nexttrack");
  await expect.poll(() => read).toContain("Plain words for the reader to select.");
  await press("stop");
  await expect(player).toHaveCount(0);
  expect(await state()).toBe("none");
});

test("selected text is read aloud from its sentence", async ({ page }) => {
  const { read } = await open(page);
  const words = page.locator(".textLayer span", { hasText: "Plain words" }).first();
  await words.dblclick();
  await page
    .getByRole("toolbar", { name: "Highlight the selection" })
    .getByRole("button", { name: "Listen" })
    .click();
  await expect.poll(() => read[0]).toBe("Plain words for the reader to select.");
  expect(read).not.toContain("The second page has a result.");
});

test("there is nothing to press while the voice is not ready", async ({ page }) => {
  await open(page, false);
  await expect(tools(page).getByRole("button", { name: "Find in the PDF" })).toBeVisible();
  await expect(tools(page).getByRole("button", { name: /Read aloud/ })).toHaveCount(0);
});

test("the paper's summary can be copied as text or saved as audio from its menu", async ({
  page,
}) => {
  const { read } = await open(page);
  await page.waitForFunction(() => "__paprish" in window);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Paper actions" }).click();
  await page.getByRole("button", { name: "Summary" }).hover();
  await page.getByRole("button", { name: "Copy as text" }).click();
  await expect(page.getByText("Summary copied.")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(
    /^Attention Is All You Need by .+\n\nThe question\./s,
  );

  await page.getByRole("button", { name: "Paper actions" }).click();
  await page.getByRole("button", { name: "Summary" }).press("ArrowRight");
  await expect(page.getByRole("button", { name: "Copy as text" })).toBeFocused();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download as audio" }).click();
  expect((await download).suggestedFilename()).toBe("A small paper - summary.wav");
  expect(read[0]).toMatch(/^Attention Is All You Need by/);
  await expect(page.getByText("Summary audio saved.")).toBeVisible();
});

test("a brief of the paper is read from its map, showing each topic as it is heard", async ({
  page,
}) => {
  const { read } = await open(page);
  await page.waitForFunction(() => "__paprish" in window);
  const tools = page.getByRole("toolbar", { name: "PDF tools" }).getByRole("button");
  const names = [
    "Find in the PDF",
    /^Page colours/,
    "Listen to a brief of the paper",
    "Read aloud from here",
    "Show the map's highlights",
    "Questions in the margin",
    "Cut out part of a page",
  ];
  await expect(tools).toHaveCount(names.length);
  for (const [i, name] of names.entries()) await expect(tools.nth(i)).toHaveAccessibleName(name);
  await tools.nth(2).click();
  await expect
    .poll(() => read[0])
    .toMatch(/^Attention Is All You Need by .+ and colleagues, 2017\.$/);
  await expect.poll(async () => (await probe(page)).selected).toEqual(["g0"]);
  const player = page.getByRole("toolbar", { name: "Reading aloud" });
  await expect(player).toHaveCount(1);
  await expect(
    page.locator("[data-testid=reader]").getByRole("toolbar", { name: "Reading aloud" }),
  ).toBeVisible();
  await player.getByRole("button", { name: "Next sentence" }).click();
  await player.getByRole("button", { name: "Next sentence" }).click();
  await expect.poll(() => read.some((r) => r.startsWith("The question."))).toBe(true);
  await expect.poll(async () => (await probe(page)).selected).toEqual(["q1"]);
  await page.getByRole("button", { name: "Stop the brief" }).click();
  await expect(player).toHaveCount(0);
});
