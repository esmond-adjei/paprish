import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron, expect, type Page, test } from "@playwright/test";

const SHOT = process.env.PAPRISH_DESKTOP_SHOT ?? ".cache/shots/library.png";

test("opens the library, and the API answers only the app", async () => {
  const data = process.env.PAPRISH_DESKTOP_DATA ?? mkdtempSync(join(tmpdir(), "paprish-desktop-"));
  const app = await electron.launch({
    args: [join(import.meta.dirname, "..")],
    env: { ...process.env, PAPRISH_DESKTOP_DATA: data } as Record<string, string>,
  });
  try {
    let page: Page | undefined;
    await expect
      .poll(() => (page = app.windows().find((w) => w.url().startsWith("http://127.0.0.1"))), {
        timeout: 240_000,
      })
      .toBeTruthy();
    const main = page as Page;
    await expect(main.getByRole("button", { name: "Add papers" })).toBeVisible({
      timeout: 120_000,
    });

    const api = await main.evaluate(
      () => (globalThis as { paprish?: { api: string } }).paprish?.api ?? "",
    );
    expect(api).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect(await main.evaluate((url) => fetch(`${url}/papers`).then((r) => r.status), api)).toBe(
      200,
    );
    expect((await fetch(`${api}/papers`)).status).toBe(401);

    await main.screenshot({ path: SHOT });
  } finally {
    await app.close();
  }
});
