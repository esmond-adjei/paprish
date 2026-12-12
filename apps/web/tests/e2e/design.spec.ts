import { expect, test } from "@playwright/test";

// Inline links inside a sentence are exempt from the 24 px rule (WCAG 2.5.8), so citations are skipped.
const smallTargets = () =>
  [...document.querySelectorAll<HTMLElement>("button, a, label:has(input), textarea")]
    .filter((e) => e.getClientRects().length && !e.closest("p"))
    .map((e) => ({
      name: e.getAttribute("aria-label") ?? e.textContent?.trim(),
      box: e.getBoundingClientRect(),
    }))
    .filter(({ box }) => box.width < 24 || box.height < 24)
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
