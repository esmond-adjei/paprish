import { expect, type Page, test } from "@playwright/test";
import { fakeApi, paper } from "./fakeApi";

const rows = (page: Page) => page.getByTestId("papers").getByRole("listitem");
const act = async (page: Page, title: string, name: string) => {
  await page.getByRole("button", { name: `Actions for ${title}` }).click();
  await page.getByRole("button", { name, exact: true }).click();
};

test("a pasted arXiv link opens the paper while its map builds", async ({ page }) => {
  await fakeApi(page, []);
  await page.goto("/");
  await expect(page.getByText("Nothing here yet")).toBeVisible();

  await page.getByLabel("arXiv link or id").fill("hello");
  await page.getByRole("button", { name: "Read" }).click();
  await expect(page.locator("main").getByRole("alert")).toContainText("not an arXiv link");

  await page.getByLabel("arXiv link or id").fill("https://arxiv.org/abs/1234.56789");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/p\/new$/);
  await expect(page.getByText("The map is being built")).toBeVisible();
  await expect(page.locator(".textLayer span").first()).toContainText("faster sorting");
});

test("one PDF opens at once, several stay in the library", async ({ page }) => {
  const api = await fakeApi(page, []);
  await page.goto("/");
  const file = (name: string) => ({
    name,
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF"),
  });
  await page.getByTestId("file").setInputFiles([file("a.pdf"), file("b.pdf")]);
  await expect(rows(page)).toHaveCount(2);
  expect(api.calls).toEqual(["POST /papers", "POST /papers"]);
  await page.getByTestId("file").setInputFiles(file("c.pdf"));
  await expect(page).toHaveURL(/\/p\/new$/);
});

test("papers can be found, renamed, stopped, retried and deleted", async ({ page }) => {
  await fakeApi(page, [paper(), paper({ id: "p2", title: "Other", authors: ["Grace Hopper"] })]);
  await page.goto("/");
  await page.getByLabel("Find a paper").fill("hopper");
  await expect(rows(page)).toHaveCount(1);
  await page.getByLabel("Find a paper").fill("");

  await act(page, "Other", "Rename");
  await page.getByLabel("Title").fill("Better name");
  await page.getByRole("dialog").getByRole("button", { name: "Rename" }).click();
  await expect(page.getByRole("link", { name: "Better name" })).toBeVisible();

  await act(page, "Better name", "Build a new map");
  await page.getByRole("dialog").getByRole("button", { name: "Build" }).click();
  await expect(page.getByRole("progressbar")).toBeVisible();
  await act(page, "Better name", "Stop");
  await expect(page.getByText("Stopped.")).toBeVisible();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("progressbar")).toBeVisible();

  await act(page, "Better name", "Delete");
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await expect(rows(page)).toHaveCount(2);
  await act(page, "Better name", "Delete");
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(rows(page)).toHaveCount(1);
});

test("the library recovers by itself when the server comes back", async ({ page }) => {
  const api = await fakeApi(page, [paper()]);
  api.down = true;
  await page.goto("/");
  await expect(page.locator("main").getByRole("alert")).toContainText("Trying again");
  api.down = false;
  await expect(rows(page)).toHaveCount(1);
  await expect(page.locator("main").getByRole("alert")).toHaveCount(0);
});

test("settings choose the model and say what is not running", async ({ page }) => {
  const api = await fakeApi(page, []);
  await page.goto("/settings");
  await expect(page.getByLabel(/small/)).toBeChecked();
  await page.getByLabel(/large/).check();
  expect(api.status.model).toBe("local:large");
  await expect(page.getByText("without sections or references")).toBeVisible();
});
