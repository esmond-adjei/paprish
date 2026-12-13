import { expect, test } from "@playwright/test";
import { fakeApi, paper } from "./fakeApi";

test("cards from the paper's terms and map come back on a schedule", async ({ page }) => {
  const api = await fakeApi(page, [paper({ graph_version: 2 })]);
  api.glossary = {
    model: "rules",
    terms: [{ term: "Attention", forms: ["attention"], meaning: "Weighing every other word." }],
  };
  await page.goto("/p/p1");
  await page.getByRole("button", { name: "Test yourself with cards" }).click();
  const cards = page.getByRole("region", { name: "Cards" });
  await expect(cards.getByText("0 of 13")).toBeVisible();
  await expect(cards.getByRole("heading", { name: "Attention" })).toBeVisible();
  await expect(cards.getByText("Weighing every other word.")).toHaveCount(0);

  await cards.getByRole("button", { name: "Show the answer" }).click();
  await expect(cards.getByText("Weighing every other word.")).toBeVisible();
  await cards.getByRole("button", { name: "Again" }).click();
  await expect(cards.getByText("0 of 13")).toBeVisible();

  await expect(cards.getByRole("heading", { name: "the Transformer" })).toBeVisible();
  await cards.getByRole("button", { name: "Show the answer" }).click();
  await cards.getByRole("button", { name: "Show where the paper says this" }).click();
  await expect(page.getByRole("tab", { name: /PDF/ }).first()).toBeVisible();
  await cards.getByRole("button", { name: "Got it" }).click();
  await expect(cards.getByText("1 of 13")).toBeVisible();

  await page.reload();
  const again = page.getByRole("region", { name: "Cards" });
  await expect(again.getByText("0 of 12")).toBeVisible();
  await expect(again.getByRole("heading", { name: "Attention" })).toBeVisible();
});

test("the cards panel says where cards come from when the paper has none yet", async ({ page }) => {
  await fakeApi(page, [paper({ graph_version: null, status: "failed" })]);
  await page.goto("/p/p1");
  await page.getByRole("button", { name: "Test yourself with cards" }).click();
  await expect(page.getByText(/Cards come from the paper's key terms and its map/)).toBeVisible();
});
