import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { fakeApi, paper } from "./fakeApi";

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

    test("the paper page has no accessibility problems", async ({ page }) => {
      await page.goto("/p/p1");
      await expect(page.locator(".mark-map").first()).toBeVisible();
      await page.getByRole("button", { name: "Show details" }).click();
      await page.locator(".textLayer span", { hasText: "faster sorting" }).click();
      await expect(page.getByTestId("inspector")).toBeVisible();
      expect(await scan(page)).toEqual([]);
      await page.getByRole("button", { name: "Ask about the paper" }).click();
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
      await page.getByRole("button", { name: "Panels" }).click();
      await page.getByTestId("panels-menu").getByLabel("Outline").check();
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Highlights", exact: true }).click();
      await page.getByRole("button", { name: "Key" }).click();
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
      await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
      expect(await scan(page)).toEqual([]);
    });
  });

test("the design catalogue has no accessibility problems", async ({ page }) => {
  await page.goto("/design");
  await expect(page.getByRole("button", { name: "Zoom in" })).toBeVisible();
  expect(await scan(page)).toEqual([]);
});
