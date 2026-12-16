import { expect, type Page, test } from "@playwright/test";
import { card, everyKind, fakeApi, paper } from "./fakeApi";
import { openWindow } from "./helpers";

const only = (...ids: string[]) => everyKind().filter((c) => ids.includes(c.id));

const bar = (page: Page) => page.getByRole("region", { name: "Status bar" });

async function openCards(page: Page) {
  await page.goto("/p/p1");
  await openWindow(page, "Cards");
  return page.getByRole("region", { name: "Cards" });
}

test("typing on the ink answers it, and a sure mistake is asked again", async ({ page }) => {
  const api = await fakeApi(page, [paper({ graph_version: 2 })]);
  api.cards = only("ink", "result");
  const cards = await openCards(page);
  await expect(bar(page).getByText("0 of 2")).toBeVisible();
  await expect(cards.getByRole("button", { name: "Certain" })).toBeDisabled();
  await cards.getByLabel("The words under the ink").fill("slower");
  await cards.getByRole("button", { name: "Certain" }).click();
  await expect(cards.getByText("You wrote")).toBeVisible();
  // Only the reader can say whether other words meant the same.
  expect(api.answers).toEqual([]);
  await cards.getByRole("button", { name: "I missed it" }).click();
  await expect(cards.getByText(/You were certain, so this one comes first/)).toBeVisible();
  expect(api.answers).toMatchObject([{ id: "ink", sure: "certain", correct: false }]);
  await cards.getByRole("button", { name: "Next" }).click();

  await cards.getByLabel("At length").check({ force: true });
  await cards.getByRole("button", { name: "Think so" }).click();
  await expect(cards.getByText("It comes back in 3 days.")).toBeVisible();
  await expect(cards.getByText("The paper says so in its second sentence.")).toBeVisible();
  await cards.getByRole("button", { name: "Show where the paper says this" }).click();
  await expect(page.getByRole("tab", { name: /PDF/ }).first()).toBeVisible();
  await cards.getByRole("button", { name: "Next" }).click();

  await expect(bar(page).getByText("1 of 2")).toBeVisible();
  await cards.getByLabel("The words under the ink").fill("Faster");
  await cards.getByRole("button", { name: "Guess" }).click();
  await expect(cards.getByText("Lucky guess.")).toBeVisible();
  await cards.getByRole("button", { name: "Next" }).click();
  await expect(cards.getByText("All caught up.")).toBeVisible();
  await expect(cards.getByText("The next cards come back in 3 days.")).toBeVisible();
  await expect(cards.getByRole("region", { name: "How well you judge yourself" })).toContainText(
    "0% right of 1",
  );
});

test("every kind of question can be asked and answered", async ({ page }) => {
  const api = await fakeApi(page, [paper({ graph_version: 2 })]);
  api.cards = only("forgery", "link", "figure", "defend", "own");
  const cards = await openCards(page);
  const next = cards.getByRole("button", { name: "Next" });

  await cards.getByLabel("We present a slower sorting method today.").check({ force: true });
  await cards.getByRole("button", { name: "Think so" }).click();
  await expect(cards.getByText("FORGED")).toBeVisible();
  await expect(cards.locator("del")).toHaveText("slower");
  await expect(cards.locator("ins")).toHaveText("faster");
  await next.click();

  await expect(cards.getByText("The missing claim")).toBeAttached();
  await expect(cards.getByText("Cortes and Vapnik, 1995")).toBeVisible();
  await cards.getByLabel("Memory is cheap").check({ force: true });
  await cards.getByRole("button", { name: "Guess" }).click();
  await expect(cards.getByText("Not this time.")).toBeVisible();
  await expect(cards.getByText("The missing claim")).toHaveCount(0);
  // Sentence ids are drawn as numbered sources; one that no sentence has is dropped.
  await expect(cards.getByText(/s000|s999/)).toHaveCount(0);
  await cards.getByRole("button", { name: "Source 1, page 1" }).hover();
  await expect(page.getByTestId("source-card")).toContainText("Sorting was studied before");
  await page.mouse.move(0, 0);
  await next.click();

  await expect(cards.getByRole("img", { name: /caption left out/ })).toBeVisible();
  await expect(cards.getByText("Time against length.")).toHaveCount(0);
  await cards.getByLabel("It grows slowly").check({ force: true });
  await cards.getByRole("button", { name: "Certain" }).click();
  await expect(cards.getByText("Time against length.")).toBeVisible();
  await next.click();

  await cards.getByLabel("Your defence").fill("It is fast.");
  await cards.getByRole("button", { name: "Think so" }).click();
  await expect(cards.getByText("Half convinced")).toBeVisible();
  await expect(cards.getByText("you left out the memory")).toBeVisible();
  await expect(cards.getByRole("list", { name: "What the paper would say" })).toContainText(
    "It needs twice the memory",
  );
  await next.click();

  await cards.getByRole("button", { name: "Think so" }).click();
  await expect(cards.getByText("For the pivot.")).toBeVisible();
  await cards.getByRole("button", { name: "I had it" }).click();
  await next.click();
  expect(api.answers.map((a) => [a.id, a.correct])).toEqual([
    ["forgery", true],
    ["link", false],
    ["figure", true],
    ["defend", true],
    ["own", true],
  ]);
});

test("questions are written from the paper on request and join the round", async ({ page }) => {
  const api = await fakeApi(page, [paper({ graph_version: null })]);
  api.toWrite = only("ink", "result");
  const cards = await openCards(page);
  await expect(cards.getByText(/Have questions written from this paper/)).toBeVisible();
  await cards.getByRole("button", { name: "Write questions" }).click();
  await expect(bar(page).getByText("0 of 2")).toBeVisible();
  await cards.getByRole("button", { name: "Remove this question" }).click();
  await expect(bar(page).getByText("0 of 1")).toBeVisible();
  expect(api.cards.map((c) => c.id)).toEqual(["result"]);
});

test("the daily five mixes papers and counts up to done", async ({ page }) => {
  const api = await fakeApi(page, [paper(), paper({ id: "p2", title: "Other" })]);
  api.cards = [...only("versus"), card({ id: "t2", paper: { id: "p2", title: "Other" } })];
  await page.goto("/");
  await page.getByRole("button", { name: "Daily five" }).click();
  const daily = page.getByRole("main", { name: "Daily five" });
  await expect(daily.getByText("sorts without a pivot", { exact: true })).toBeVisible();
  await daily.getByLabel("A small paper").check({ force: true });
  await daily.getByRole("button", { name: "Think so" }).click();
  await daily.getByRole("button", { name: "Next" }).click();
  await expect(daily.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
  await expect(daily.getByText("Other")).toBeVisible();
  await daily.getByLabel("Your answer").fill("sorting");
  await daily.getByRole("button", { name: "Certain" }).click();
  await daily.getByRole("button", { name: "Finish" }).click();
  await expect(daily.getByText("That is today's 2.")).toBeVisible();
  expect(api.answers.every((a) => a.daily)).toBe(true);
  await page.reload();
  await expect(daily.getByText("That is today's 2.")).toBeVisible();
});

test("margin questions ink out the passage until it is answered", async ({ page }) => {
  const api = await fakeApi(page, [paper()]);
  api.cards = only("ink", "defend");
  await page.goto("/p/p1");
  const pdf = page.getByTestId("reader");
  await expect(pdf.locator(".textLayer").first()).toContainText("faster");
  await expect(pdf.locator(".ask-mark")).toHaveCount(0);
  await pdf.getByRole("button", { name: "Questions in the margin" }).click();
  await expect(pdf.locator(".ask-mark")).toHaveCount(2);
  const ink = pdf.locator(".mark-ink");
  await expect(ink).toHaveCount(1);
  // Only the hidden word is covered, not its sentence.
  const word = await pdf.locator(".textLayer span", { hasText: "faster" }).first().boundingBox();
  const bar = await ink.boundingBox();
  expect(bar?.width).toBeLessThan((word?.width ?? 0) / 3);

  await pdf.getByRole("button", { name: /Under the ink/ }).click();
  const ask = page.getByRole("dialog", { name: "Question" });
  await ask.getByLabel("The words under the ink").fill("faster");
  await ask.getByRole("button", { name: "Think so" }).click();
  await ask.getByRole("button", { name: "Done" }).click();
  await expect(ask).toHaveCount(0);
  await expect(ink).toHaveCount(0);
  await expect(pdf.locator(".ask-mark")).toHaveCount(1);
});

test("a highlight becomes a card", async ({ page }) => {
  const api = await fakeApi(page, [paper()]);
  api.notes = [
    {
      id: "h1",
      paper_id: "p1",
      page: 1,
      bboxes: [{ page: 1, x0: 72, y0: 81, x1: 330, y1: 95 }],
      quote: "We present a faster sorting method today.",
      color: "yellow",
      created_at: "",
      updated_at: "",
    },
  ];
  await page.goto("/p/p1");
  await page.locator(".mark-own").first().waitFor();
  const at = await page.locator(".mark-own").first().boundingBox();
  if (!at) throw new Error("no highlight");
  await page.mouse.click(at.x + 20, at.y + at.height / 2);
  await page.getByTestId("note").getByRole("button", { name: "Make a card" }).click();
  const make = page.getByRole("dialog", { name: "Make a card" });
  await expect(make.getByLabel("Answer")).toHaveValue("We present a faster sorting method today.");
  await make.getByLabel("Question").fill("What is new here?");
  await make.getByRole("button", { name: "Save card" }).click();
  await expect(make).toHaveCount(0);
  expect(api.cards).toMatchObject([
    { kind: "own", prompt: "What is new here?", spans: [{ page: 1 }] },
  ]);
});

test("the map fades what is not remembered and asks about it", async ({ page }) => {
  const api = await fakeApi(page, [paper({ graph_version: 2 })]);
  api.cards = [card({ ...only("link")[0], id: "link" })];
  await page.goto("/p/p1?show=map");
  await page.getByRole("button", { name: "Show what you remember" }).click();
  const badge = page.getByTestId("ask-badge");
  await expect(badge).toHaveCount(1);
  await expect(badge).toBeVisible();
  await badge.click();
  const ask = page.getByRole("dialog", { name: "Question" });
  await ask.getByLabel("Sorting can be faster").check({ force: true });
  await ask.getByRole("button", { name: "Think so" }).click();
  await ask.getByRole("button", { name: "Done" }).click();
  await expect(badge).toHaveCount(0);
});

test("skipping keeps nothing, while not knowing shows the answer and counts", async ({ page }) => {
  const api = await fakeApi(page, [paper({ graph_version: 2 })]);
  api.cards = only("result", "defend");
  const cards = await openCards(page);
  const skip = cards.getByRole("button", { name: "Skip" });
  await expect(cards.getByText("Call the result")).toBeVisible();
  await skip.click();
  await expect(cards.getByText("Defend it")).toBeVisible();
  await cards.getByRole("button", { name: "I don't know" }).click();
  await expect(cards.getByText("It needs twice the memory")).toBeVisible();
  await expect(cards.getByText("Now you have seen it.")).toBeVisible();
  expect(api.answers).toMatchObject([{ id: "defend", sure: "guess", correct: false }]);
  await cards.getByRole("button", { name: "Next" }).click();
  await skip.click();
  await expect(cards.getByText("Defend it")).toBeVisible();
  await skip.click();
  await expect(cards.getByText("You skipped 2 questions.")).toBeVisible();
  expect(api.answers).toHaveLength(1);
  await cards.getByRole("button", { name: "Ask them now" }).click();
  await expect(bar(page).getByText("0 of 2")).toBeVisible();
});

test("the status bar says what is left and has questions written", async ({ page }) => {
  const api = await fakeApi(page, [paper({ graph_version: 2 })]);
  api.cards = only("link");
  api.toWrite = only("ink");
  await openCards(page);
  await bar(page).getByRole("button", { name: "Cards in this round" }).click();
  const facts = page.getByRole("dialog", { name: "Cards in this round" });
  await expect(facts).toContainText("New1");
  await page.keyboard.press("Escape");
  await bar(page)
    .getByRole("button", { name: /questions written/ })
    .click();
  await expect(bar(page).getByText("0 of 2")).toBeVisible();
  await expect(bar(page).getByRole("button", { name: /questions written/ })).toHaveCount(0);
});

test("a source lights up in a PDF that is slow to draw", async ({ page }) => {
  await page.addInitScript(() => {
    // pdf.js draws in animation frames, so holding them holds the page blank.
    const frame = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (fn) =>
      document.querySelector(".pdf-scroll") ? window.setTimeout(() => frame(fn), 3500) : frame(fn);
  });
  const api = await fakeApi(page, [paper({ graph_version: 2 })]);
  api.cards = only("link");
  await page.goto("/p/p1");
  await page.getByRole("button", { name: "Cards", exact: true }).first().click();
  const cards = page.getByRole("region", { name: "Cards" });
  await cards.getByRole("button", { name: "I don't know" }).click();
  await cards.getByRole("button", { name: "Source 1, page 1" }).click();
  await expect(page.locator(".mark-focus").first()).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".mark-focus")).toHaveCount(0, { timeout: 15_000 });
});

test("the chat makes questions when asked, and offers one after an answer worth keeping", async ({
  page,
}) => {
  const api = await fakeApi(page, [paper({ graph_version: 2 })]);
  api.reply = "Sorting is quick [s0007].";
  api.study = "the sorting speed";
  await page.goto("/p/p1");
  await openWindow(page, "Chat");
  const chat = page.getByRole("region", { name: "Ask about the paper" });
  await expect(chat.getByRole("button", { name: "Quiz me on this paper" })).toBeVisible();
  const box = chat.getByRole("textbox");
  await box.fill("How fast is it?");
  await box.press("Enter");
  const offer = chat.getByRole("button", { name: "Quiz me on the sorting speed" });
  await expect(offer).toBeVisible();
  await expect(chat.getByRole("button", { name: "Make a card" })).toHaveCount(0);

  api.toMake = only("ink", "result");
  await offer.click();
  const made = chat.getByRole("list", { name: "Questions made for you" });
  await expect(made.getByRole("listitem")).toHaveCount(2);
  await expect(offer).toHaveCount(0);
  expect(api.asked.at(-1)).toMatchObject({ question: "Quiz me on the sorting speed" });
  // The list must not give the answer away.
  await expect(made).not.toContainText("faster");
  await made.getByRole("button", { name: /Call the result/ }).click();
  const question = page.getByRole("dialog", { name: "Question" });
  await expect(question.getByRole("heading", { name: /How closely/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await chat.getByRole("button", { name: "Ask me all" }).click();
  await expect(question.getByText("Under the ink")).toBeVisible();
});
