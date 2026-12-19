import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type Browser,
  chromium,
  _electron as electron,
  expect,
  type Page,
  test,
} from "@playwright/test";

const SHOT = process.env.PAPRISH_DESKTOP_SHOT ?? ".cache/shots/library.png";
// A packaged binary to test instead of this folder, and a PDF to open with the app.
const EXE = process.env.PAPRISH_DESKTOP_EXE;
const PDF = process.env.PAPRISH_DESKTOP_PDF;

function freePort(): Promise<number> {
  return new Promise((done) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      server.close(() => done(port));
    });
  });
}

/** Starts the app; a packaged build has --inspect fused off, so it is driven over CDP instead. */
async function launch(env: Record<string, string>, args: string[]) {
  if (!EXE) {
    const app = await electron.launch({ args: [join(import.meta.dirname, ".."), ...args], env });
    return { windows: () => app.windows(), close: () => app.close() };
  }
  const port = await freePort();
  const proc = spawn(EXE, [`--remote-debugging-port=${port}`, ...args], { env, stdio: "ignore" });
  let browser: Browser | undefined;
  await expect
    .poll(
      async () =>
        (browser = await chromium
          .connectOverCDP(`http://127.0.0.1:${port}`)
          .catch(() => undefined)),
      { timeout: 60_000 },
    )
    .toBeTruthy();
  return {
    windows: () => browser?.contexts().flatMap((c) => c.pages()) ?? [],
    close: async () => {
      const gone = new Promise((done) => proc.once("exit", done));
      proc.kill("SIGTERM");
      await gone;
    },
  };
}

test("opens the library, and the API answers only the app", async () => {
  const data = process.env.PAPRISH_DESKTOP_DATA ?? mkdtempSync(join(tmpdir(), "paprish-desktop-"));
  const app = await launch(
    { ...process.env, PAPRISH_DESKTOP_DATA: data } as Record<string, string>,
    PDF ? [PDF] : [],
  );
  try {
    let page: Page | undefined;
    await expect
      .poll(() => (page = app.windows().find((w) => w.url().startsWith("http://127.0.0.1"))), {
        timeout: 240_000,
      })
      .toBeTruthy();
    const main = page as Page;
    const api = await main.evaluate(
      () => (globalThis as { paprish?: { api: string } }).paprish?.api ?? "",
    );
    expect(api).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect(await main.evaluate((url) => fetch(`${url}/papers`).then((r) => r.status), api)).toBe(
      200,
    );
    expect((await fetch(`${api}/papers`)).status).toBe(401);

    if (PDF) {
      await expect(main).toHaveURL(/\/p\/[^/]+$/, { timeout: 60_000 });
      const papers = await main.evaluate(
        (url) => fetch(`${url}/papers`).then((r) => r.json()),
        api,
      );
      expect(papers).toHaveLength(1);
    } else {
      await expect(main.getByRole("button", { name: "Add papers" })).toBeVisible({
        timeout: 120_000,
      });
    }

    await main.screenshot({ path: SHOT });
  } finally {
    await app.close();
  }
});
