import { expect, test } from "@playwright/test";

// Inline links inside a sentence are exempt from the 24 px rule (WCAG 2.5.8), so citations are skipped.
const smallTargets = () =>
  [...document.querySelectorAll<HTMLElement>("button, a, label:has(input), textarea")]
    .filter((e) => e.getClientRects().length && !e.closest("p"))
    .map((e) => ({
      name: e.getAttribute("aria-label") ?? e.textContent?.trim(),
      box: e.getBoundingClientRect(),
    }))
    .filter(({ box }) => box.width < 23.5 || box.height < 23.5)
    .map(({ name, box }) => `${name} ${Math.round(box.width)}x${Math.round(box.height)}`);

for (const path of ["/design", "/design/library", "/design/paper"]) {
  test(`${path} keeps every target at 24 px or more, in both densities`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole("navigation", { name: "Design pages" })).toBeVisible();
    expect(await page.evaluate(smallTargets)).toEqual([]);
    await page.getByText("Compact", { exact: true }).click();
    expect(await page.evaluate(smallTargets)).toEqual([]);
  });
}

test("an icon button names itself in a tooltip with its shortcut", async ({ page }) => {
  await page.goto("/design/paper");
  await page.getByRole("button", { name: "Zoom in" }).focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  const tip = page.locator(".tooltip:popover-open");
  await expect(tip).toHaveText("Zoom in+");
  await page.keyboard.press("Escape");
  await expect(tip).toHaveCount(0);
});

test("previewing a theme leaves the app's theme alone", async ({ page }) => {
  await page.goto("/design");
  const before = await page.evaluate(() => localStorage.getItem("paprish.theme"));
  await page.getByText("Dark", { exact: true }).click();
  await page.getByText("Light", { exact: true }).click();
  expect(await page.evaluate(() => localStorage.getItem("paprish.theme"))).toBe(before);
  await expect(page.locator("[data-theme='light']")).toHaveCount(1);
});

test("ticking one paper turns every paper icon into a checkbox", async ({ page }) => {
  await page.goto("/design/library");
  const boxes = page.getByRole("checkbox", { name: /^Choose / });
  await expect(boxes.nth(1)).toHaveCSS("opacity", "0");
  await boxes.nth(2).check();
  await expect(page.getByRole("toolbar", { name: "Chosen papers" })).toContainText("1 chosen");
  await expect(boxes.nth(1)).toHaveCSS("opacity", "1");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("toolbar", { name: "Chosen papers" })).toHaveCount(0);
});

test("dropped PDFs appear at once and fill in their details", async ({ page }) => {
  await page.goto("/design/library");
  const table = page.locator("main table");
  const drop = await page.evaluateHandle(() => {
    const dt = new DataTransfer();
    dt.items.add(new File(["%PDF"], "anytime_planning.pdf", { type: "application/pdf" }));
    return dt;
  });
  await table.dispatchEvent("dragenter", { dataTransfer: drop });
  await expect(page.getByText("Drop to add 1 PDF")).toBeVisible();
  await table.dispatchEvent("drop", { dataTransfer: drop });
  await expect(page.locator("tbody tr").first()).toContainText("anytime planning");
  await expect(page.locator("tbody tr").first()).toContainText(
    "Anytime Planning with Learned Stopping Rules",
  );
});

test("a paper opens in a tab and closing the tab returns to the library", async ({ page }) => {
  await page.goto("/design/library");
  await page.getByRole("button", { name: "Open", exact: true }).click();
  const tab = page.getByRole("tab", { name: /Learning Robot Metareasoning/ });
  await expect(tab).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("region", { name: "PDF" })).toBeVisible();
  await page.getByRole("tablist").locator("[data-close]").click();
  await expect(page.getByRole("tab", { name: "Library" })).toHaveAttribute("aria-selected", "true");

  await page.getByRole("button", { name: "Open", exact: true }).click();
  await expect(tab).toHaveAttribute("aria-keyshortcuts", "Delete");
  await tab.focus();
  await page.keyboard.press("Delete");
  await expect(tab).toHaveCount(0);
});

test("a citation in the answer lights up its source in the PDF", async ({ page }) => {
  await page.goto("/design/paper");
  await page.getByRole("button", { name: "Show the source on page 4" }).last().click();
  await expect(page.locator('[data-cite="refit"]')).toHaveClass(/cite-focus/);
  await expect(page.locator('[data-cite="refit"]')).not.toHaveClass(/cite-focus/, {
    timeout: 3000,
  });
});

test("panes resize from the keyboard", async ({ page }) => {
  await page.goto("/design/library");
  const edge = page.getByRole("separator", { name: "Resize folders" });
  await expect(edge).toHaveAttribute("aria-valuenow", "240");
  await edge.focus();
  await page.keyboard.press("ArrowRight");
  await expect(edge).toHaveAttribute("aria-valuenow", "256");
});
