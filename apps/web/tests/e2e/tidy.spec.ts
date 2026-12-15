import { expect, test } from "@playwright/test";
import type { DuplicateCopy } from "../../src/types/library";
import { fakeApi, paper } from "./fakeApi";

test("deleted papers wait in Trash to be restored or deleted for good", async ({ page }) => {
  const api = await fakeApi(page, [
    paper({ id: "a", title: "Alpha" }),
    paper({ id: "b", title: "Beta" }),
    paper({ id: "c", title: "Gamma" }),
  ]);
  await page.goto("/");
  const side = page.getByRole("navigation", { name: "Folders" });
  const bin = side.getByTestId("trash");
  const table = page.getByTestId("paper-table");
  for (const name of ["Alpha", "Beta"])
    await table.locator("tbody tr").filter({ hasText: name }).dragTo(bin);
  await expect(table.locator("tbody tr")).toHaveCount(1);
  await expect(bin).toContainText("2");

  await bin.getByRole("button", { name: "Trash" }).click();
  const view = page.getByRole("main", { name: "Trash" });
  await expect(view.getByTestId("trashed")).toHaveCount(2);
  await view.getByRole("button", { name: "Restore Alpha" }).click();
  await expect(view.getByTestId("trashed")).toHaveCount(1);
  expect(api.papers.map((p) => p.id).sort()).toEqual(["a", "c"]);

  await view.getByRole("button", { name: "Delete Beta for good" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  expect(api.trash).toHaveLength(1);
  await view.getByRole("button", { name: "Empty Trash" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Empty Trash" }).click();
  await expect(view.getByRole("heading", { name: "Trash is empty" })).toBeVisible();
  expect(api.trash).toEqual([]);

  await side.getByRole("button", { name: "All papers" }).click();
  await expect(table.locator("tbody tr")).toHaveCount(2);
});

test("duplicates are merged into the copy chosen, or kept apart, and both can be undone", async ({
  page,
}) => {
  const papers = [
    paper({ id: "a", title: "Fast sorts" }),
    paper({ id: "b", title: "Fast sorts", source: "arxiv", year: 2011, graph_version: null }),
    paper({ id: "c", title: "Slow sorts" }),
    paper({ id: "d", title: "Slow sorts", year: 2001 }),
  ];
  const [a, b, c, d] = papers.map((p): DuplicateCopy => ({ paper: p })) as [
    DuplicateCopy,
    DuplicateCopy,
    DuplicateCopy,
    DuplicateCopy,
  ];
  const api = await fakeApi(page, papers);
  api.duplicates = [
    { copies: [{ ...a, highlights: 3, has_notes: true }, b], reasons: ["arxiv", "title"] },
    { copies: [c, d], reasons: ["title"] },
  ];
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Folders" })
    .getByRole("button", { name: "Duplicates" })
    .click();
  const view = page.getByRole("main", { name: "Duplicates" });
  const groups = view.getByTestId("duplicates");
  await expect(groups).toHaveCount(2);
  const fast = groups.filter({ hasText: "Fast sorts" });
  await expect(fast).toContainText("Same arXiv id and title");
  await expect(fast).toContainText("The other copy goes to Trash.");
  await fast.getByRole("radio").nth(1).check();
  await expect(fast).toContainText("3 highlights and notes will join this copy");
  await expect(fast).toContainText("a map can't move");

  await fast.getByRole("button", { name: "Merge" }).click();
  await expect(groups).toHaveCount(1);
  expect(api.trash.map((p) => [p.id, p.merged_into])).toEqual([["a", "b"]]);
  const notices = page.getByRole("region", { name: "Notices" });
  await expect(notices).toContainText("Merged 2 copies into one");
  await notices.getByRole("button", { name: "Undo" }).click();
  await expect(groups).toHaveCount(2);
  expect(api.trash).toEqual([]);

  const slow = groups.filter({ hasText: "Slow sorts" });
  await slow.getByRole("button", { name: "Not duplicates" }).click();
  await expect(groups).toHaveCount(1);
  await notices.getByRole("button", { name: "Undo" }).last().click();
  await expect(groups).toHaveCount(2);

  await view.getByRole("button", { name: "Merge all" }).click();
  await expect(view.getByRole("heading", { name: "No duplicates" })).toBeVisible();
  expect(api.papers.map((p) => p.id).sort()).toEqual(["b", "c"]);
});
