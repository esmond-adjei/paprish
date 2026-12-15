import { expect, test } from "@playwright/test";
import { fakeApi } from "./fakeApi";

test("a look changes corners, type, accent and paper, and stays after a reload", async ({
  page,
}) => {
  await fakeApi(page, []);
  await page.goto("/settings#appearance");
  const html = page.locator("html");
  const radius = () =>
    page
      .getByRole("button", { name: "Surprise me" })
      .evaluate((e) => getComputedStyle(e).borderRadius);
  expect(await radius()).toBe("6px");

  await page.getByText("Archive", { exact: true }).click();
  await expect(html).toHaveAttribute("data-font", "serif");
  await expect(html).toHaveAttribute("data-tint", "paper");
  await expect(html).toHaveAttribute("data-corners", "sharp");
  await expect(page.getByRole("radio", { name: "Archive" })).toBeChecked();
  expect(await radius()).toBe("0px");

  await page.getByTitle("Rose").click();
  await expect(html).toHaveAttribute("data-accent", "rose");
  await expect(page.getByRole("radio", { name: "Archive" })).not.toBeChecked();

  await page.reload();
  await expect(html).toHaveAttribute("data-accent", "rose");
  await expect(html).toHaveAttribute("data-font", "serif");

  await page.getByText("Studio", { exact: true }).click();
  for (const attr of ["data-font", "data-tint", "data-corners", "data-accent"])
    await expect(html).not.toHaveAttribute(attr, /.+/);
});
