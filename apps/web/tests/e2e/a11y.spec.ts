import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { everyKind, fakeApi, paper } from "./fakeApi";
import { display, openWindow } from "./helpers";

async function scan(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  return violations.map(
    (v) =>
      `${v.id} (${v.impact}): ${v.nodes.map((n) => `${n.target.join(" ")} | ${n.failureSummary?.replace(/\s+/g, " ")}`).join(" || ")}`,
  );
}

const PAPERS = () => [
  paper({ graph_version: 2, abstract: "We sort fast.", doi: "10.1/x" }),
  paper({ id: "p2", title: "Other", graph_version: null }),
  paper({ id: "p3", title: "Broken", has_document: false, status: "failed", error: "Stopped" }),
];

for (const theme of ["light", "dark"])
  test.describe(`${theme} theme`, () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript((t) => localStorage.setItem("paprish.theme", t), theme);
      await fakeApi(page, PAPERS());
    });

    test("the library has no accessibility problems", async ({ page }) => {
      await page.goto("/");
      await page.getByRole("row").nth(1).click();
      await expect(page.getByRole("complementary", { name: "Paper details" })).toBeVisible();
      expect(await scan(page)).toEqual([]);
    });

    test("cards, asked and answered, have no accessibility problems", async ({ page }) => {
      test.setTimeout(90_000);
      const api = await fakeApi(page, PAPERS());
      api.cards = everyKind();
      await page.goto("/p/p1");
      await openWindow(page, "Cards");
      const question = page.getByTestId("question");
      const kinds = everyKind().filter((c) => c.kind !== "versus").length;
      for (let i = 0; i < kinds; i++) {
        await expect(question.getByRole("button", { name: "I don't know" })).toBeVisible();
        expect(await scan(page)).toEqual([]);
        await question.getByRole("button", { name: "I don't know" }).click();
        await page.waitForTimeout(500);
        expect(await scan(page)).toEqual([]);
        await question.getByRole("button", { name: "Next" }).click();
      }
    });

    test("the library's notes, with filters, have no accessibility problems", async ({ page }) => {
      const api = await fakeApi(page, PAPERS());
      const box = { page: 1, x0: 72, y0: 90, x1: 300, y1: 102 };
      api.notes = [
        {
          id: "h1",
          paper_id: "p1",
          page: 1,
          bboxes: [box],
          quote: "A passage",
          color: "green",
          comment: "Why? #later",
          created_at: "",
          updated_at: "2026-12-15T10:00:00Z",
        },
      ];
      api.notebooks.p1 = {
        id: "nb",
        paper_id: "p1",
        title: "",
        doc: { type: "doc", content: [] },
        text: "# Ideas\n\n- [ ] Check the proof #method",
        version: 1,
        created_at: "",
        updated_at: "2026-12-15T11:00:00Z",
      };
      await page.goto("/");
      await page
        .getByRole("navigation", { name: "Folders" })
        .getByRole("button", { name: "Notes" })
        .click();
      const notes = page.getByRole("main", { name: "Notes" });
      await expect(notes.getByRole("region")).toHaveCount(1);
      expect(await scan(page)).toEqual([]);
      await notes.getByText("Highlights", { exact: true }).click();
      await page.getByRole("button", { name: "#later", exact: true }).click();
      await expect(notes.getByRole("region")).toHaveCount(1);
      expect(await scan(page)).toEqual([]);
    });

    test("the paper page has no accessibility problems", async ({ page }) => {
      await page.goto("/p/p1");
      await expect(page.locator(".mark-map").first()).toBeVisible();
      await display(page, "Details");
      await page.locator(".textLayer span", { hasText: "faster sorting" }).click();
      await expect(page.getByTestId("inspector")).toBeVisible();
      expect(await scan(page)).toEqual([]);
      await openWindow(page, "Chat");
      await expect(page.getByRole("region", { name: "Ask about the paper" })).toBeVisible();
      expect(await scan(page)).toEqual([]);
    });

    test("open panels and popovers have no accessibility problems", async ({ page }) => {
      await page.addInitScript(() => localStorage.setItem("paprish.density", "compact"));
      await page.goto("/");
      await page.getByRole("button", { name: "Add papers" }).click();
      await expect(page.getByRole("dialog", { name: "Add papers" })).toBeVisible();
      expect(await scan(page)).toEqual([]);
      await page.keyboard.press("Escape");

      await page.goto("/p/p1");
      await expect(page.locator(".mark-map").first()).toBeVisible();
      await openWindow(page, "Outline", "left");
      await page.getByRole("button", { name: "Highlights", exact: true }).click();
      await display(page, "Key");
      await expect(page.getByTestId("key")).toBeVisible();
      expect(await scan(page)).toEqual([]);
      await page.getByTestId("open-search").click();
      await page.keyboard.type("translation");
      await expect(page.getByTestId("search").getByRole("option").first()).toBeVisible();
      expect(await scan(page)).toEqual([]);
      await page.keyboard.type("zzz");
      await expect(page.getByTestId("search")).toContainText("Nothing in this paper matches.");
      expect(await scan(page)).toEqual([]);
    });

    test("the notes, with a quote, a checklist and the block menu, have no accessibility problems", async ({
      page,
    }) => {
      await page.goto("/p/p1");
      const line = page.locator(".textLayer span", { hasText: "faster sorting" });
      await expect(line).toBeVisible();
      await line.dblclick();
      await page.getByRole("button", { name: "To notes" }).click();
      await expect(page.locator(".note-quote")).toBeVisible();
      await page.keyboard.type("[ ] read again\n/");
      await expect(page.getByRole("listbox", { name: "Blocks" })).toBeVisible();
      expect(await scan(page)).toEqual([]);
    });

    test("settings have no accessibility problems", async ({ page }) => {
      await page.goto("/settings");
      for (const name of ["Appearance", "Voice", "Connections", "Models", "Status"]) {
        await page.getByRole("tab", { name }).click();
        await expect(page.getByRole("tabpanel", { name })).toBeVisible();
        expect(await scan(page), name).toEqual([]);
      }
    });
  });

test("the design catalogue has no accessibility problems", async ({ page }) => {
  await page.goto("/design");
  await expect(page.getByRole("button", { name: "Zoom in" })).toBeVisible();
  expect(await scan(page)).toEqual([]);
});
