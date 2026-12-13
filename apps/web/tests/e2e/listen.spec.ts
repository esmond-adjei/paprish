import { expect, type Page, test } from "@playwright/test";
import type { DocModel } from "@/types/docmodel";
import { fakeApi, paper } from "./fakeApi";
import { fakeSpeech } from "./helpers";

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
  const read = await fakeSpeech(page, true, voice);
  await page.goto("/p/p1");
  await expect(page.locator(".textLayer").first()).toContainText("faster sorting");
  return read;
}

const tools = (page: Page) => page.getByRole("toolbar", { name: "PDF tools" });

test("the paper is read aloud from the top, sentence by sentence, without citations or references", async ({
  page,
}) => {
  const read = await open(page);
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

test("selected text is read aloud from its sentence", async ({ page }) => {
  const read = await open(page);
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
