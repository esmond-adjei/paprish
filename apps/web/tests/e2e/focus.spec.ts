import { expect, type Page, test } from "@playwright/test";
import { everyKind, fakeApi, paper } from "./fakeApi";
import { openWindow } from "./helpers";

const bar = (page: Page) => page.getByRole("region", { name: "Status bar" });
const button = (page: Page, name: string | RegExp) => bar(page).getByRole("button", { name });
const popover = (page: Page, name: string | RegExp) => page.getByRole("dialog", { name });

/** One line, never taller, with nothing pushed out of it or under its neighbour. */
async function fits(page: Page) {
  for (const width of [1440, 800, 560, 400]) {
    await page.setViewportSize({ width, height: 900 });
    const bad = await bar(page).evaluate((el) => {
      const edge = el.getBoundingClientRect();
      const boxes = [...el.querySelectorAll("button, [role=slider], input")]
        .filter((b) => b.checkVisibility() && !b.closest("[popover]"))
        .map((b) => ({ name: b.textContent, box: b.getBoundingClientRect() }))
        .sort((a, b) => a.box.left - b.box.left);
      return [
        edge.height === 24 ? null : `height ${edge.height}`,
        ...boxes.map(({ name, box }, i) => {
          const before = boxes[i - 1]?.box.right ?? edge.left;
          const inside =
            box.top >= edge.top && box.bottom <= edge.bottom && box.right <= edge.right;
          return inside && box.left >= before - 1 ? null : `${name} at ${box.left}`;
        }),
      ].filter(Boolean);
    });
    expect(bad, `at ${width} px`).toEqual([]);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

const open = async (page: Page) => {
  await page.goto("/p/p1");
  await expect(page.locator(".textLayer span").first()).toContainText("faster sorting");
};

test("time on a page is counted, kept, and stops when turned off", async ({ page }) => {
  const api = await fakeApi(page, [paper()]);
  api.reading.p1 = { "1": 300, "2": 300 };
  await open(page);
  await expect(button(page, "Reading time")).toContainText("10 min");
  await page.mouse.move(400, 400);
  await expect
    .poll(() => api.reading.p1?.["1"] ?? 0, { timeout: 25_000 })
    .toBeGreaterThanOrEqual(305);

  await button(page, "Reading time").click();
  await expect(popover(page, "Reading time")).toContainText("This paper in all");
  await expect(popover(page, "Reading time").getByRole("listitem")).toHaveCount(7);
  await page.keyboard.press("Escape");
  await fits(page);

  await page.goto("/settings#appearance");
  await page.getByLabel("Time my reading and show it in the status bar").uncheck();
  await open(page);
  await expect(button(page, "Reading time")).toHaveCount(0);
});

test("the strip of pages moves through the paper by click and by key", async ({ page }) => {
  await fakeApi(page, [paper()]);
  await open(page);
  const strip = bar(page).getByRole("slider", { name: "Place in the paper" });
  await expect(strip).toHaveAttribute("aria-valuenow", "1");
  await strip.press("ArrowRight");
  await expect(strip).toHaveAttribute("aria-valuenow", "2");
  await expect(strip).toHaveAttribute("aria-valuetext", /Page 2 · Results/);
  const box = await strip.boundingBox();
  await strip.click({ position: { x: (box?.width ?? 0) * 0.2, y: 8 } });
  await expect(strip).toHaveAttribute("aria-valuenow", "1");
});

test("a focus session runs from goal to receipt to break", async ({ page }) => {
  const api = await fakeApi(page, [paper(), paper({ id: "p2", title: "Other" })]);
  // A defence is never asked in a break.
  api.cards = everyKind().filter((c) => c.kind === "result" || c.kind === "defend");
  await open(page);
  await button(page, "Start a focus session").click();
  const start = popover(page, "Start a focus session");
  await expect(start.getByLabel("Finish Introduction")).toBeChecked();
  await start.getByText("25 minutes").click();
  await start.getByRole("button", { name: "Start" }).click();
  await expect(button(page, "Change the goal")).toContainText("25 minutes");
  await expect(bar(page)).toContainText("24:5");
  await expect(page.getByTestId("candle")).toBeAttached();
  await fits(page);

  await page.locator(".textLayer").first().click();
  await page.keyboard.press("n");
  const thought = bar(page).getByRole("textbox", { name: "Save a thought" });
  await expect(thought).toBeFocused();
  await fits(page);
  await thought.fill("compare with radix sort");
  await thought.press("Enter");

  await button(page, "Pause").click();
  await expect(button(page, "Resume")).toBeVisible();
  await page.reload();
  await expect(button(page, "Resume")).toBeVisible();
  await button(page, "Resume").click();

  await page.getByRole("link", { name: "paprish" }).click();
  await expect(page).toHaveURL(/\/$/);
  await button(page, "Back to your focus session").click();
  await expect(page).toHaveURL(/\/p\/p1$/);

  await button(page, "Finish the session").click();
  await fits(page);
  await button(page, "What you did").click();
  const receipt = popover(page, "What you did");
  await expect(receipt).toContainText("Part of the way");
  await expect(receipt).toContainText("compare with radix sort");
  await receipt.getByRole("button", { name: "Add to notes" }).click();
  await expect.poll(() => api.notebooks.p1?.text ?? "").toContain("compare with radix sort (p. 1)");
  await button(page, "What you did").click();
  await expect(receipt).not.toContainText("compare with radix sort");
  await page.keyboard.press("Escape");

  await button(page, "Take a five-minute break").click();
  await expect(bar(page)).toContainText(/4:5\d|5:00/);
  await fits(page);
  await button(page, "Write down the main idea").click();
  await bar(page)
    .getByRole("textbox", { name: "What was the main idea?" })
    .fill("sorting can be faster");
  await page.keyboard.press("Enter");
  await button(page, "Question").click();
  await fits(page);
  const question = popover(page, "Question");
  await question.getByLabel("At length").check({ force: true });
  await question.getByRole("button", { name: "Think so" }).click();
  await question.getByRole("button", { name: "Done" }).click();
  expect(api.answers).toMatchObject([{ id: "result", sure: "think", correct: true }]);
  await expect(bar(page)).toContainText("Rest your eyes for a while.");
  await button(page, "Back to reading").click();
  await expect(button(page, "Start a focus session")).toBeVisible();
});

test("work under way leaves the strip of pages clear, with cards open or not", async ({ page }) => {
  const api = await fakeApi(page, [
    paper({
      status: "extracting",
      job_id: "j",
      progress: { stage: "extracting", percent: 40, message: "Read 2 of 5 parts" },
    }),
  ]);
  api.cards = everyKind();
  await open(page);
  // Buttons may not reach past the group that clips them, which a check of their own boxes would miss.
  const clipped = () =>
    bar(page).evaluate((el) =>
      [...el.querySelectorAll("button, button *")]
        .filter((b) => b.checkVisibility() && !b.closest("[popover]") && b.clientWidth)
        .filter((b) => {
          const strip = el.querySelector("[role=slider]")?.getBoundingClientRect();
          const box = b.getBoundingClientRect();
          return strip && box.left < strip.left && box.right > strip.left;
        })
        .map((b) => b.textContent),
    );
  const clear = async () => {
    for (const width of [1440, 1280, 1100, 1001, 900, 720]) {
      await page.setViewportSize({ width, height: 700 });
      expect(await clipped(), `at ${width} px`).toEqual([]);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  };
  await expect(button(page, /Building the map/)).toBeVisible();
  await clear();
  await openWindow(page, "Cards");
  await expect(button(page, "Cards in this round")).toBeVisible();
  await clear();
  await fits(page);
  await button(page, /Work in progress: 1/).click();
  await expect(popover(page, "Work in progress")).toContainText("A small paper");
});

test("a goal that is reached leaves the session running", async ({ page }) => {
  await fakeApi(page, [paper()]);
  await page.addInitScript(() => {
    if (localStorage.getItem("paprish.focus")) return;
    const goal = { kind: "pages", count: 1 };
    const pages = { 1: 30 };
    const session = {
      paperId: "p1",
      goal,
      startedAt: 0,
      kept: 60000,
      since: null,
      pages,
      cards: 0,
    };
    localStorage.setItem(
      "paprish.focus",
      JSON.stringify({ phase: "focus", session, breakEnds: 0, thoughts: {} }),
    );
  });
  await open(page);
  await expect(button(page, "Change the goal")).toContainText("Goal reached");
  await expect(button(page, "Finish the session")).toBeVisible();
  await fits(page);
});
