import { expect, type Page, test, type WebSocketRoute } from "@playwright/test";
import { fakeApi, paper } from "./fakeApi";

test.use({
  permissions: ["microphone"],
  launchOptions: {
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
  },
});

const cues = (page: Page) => page.evaluate(() => (window as unknown as { tones: number[] }).tones);

async function chat(page: Page, ready = true) {
  await page.addInitScript(() => {
    const tones: number[] = [];
    Object.assign(window, { tones });
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (when?: number) {
      tones.push(this.frequency.value);
      start.call(this, when);
    };
  });
  await fakeApi(page, [paper({ graph_version: 2 })]);
  await page.route("**/localhost:8100/health", (r) =>
    ready ? r.fulfill({ json: { ready, status: "ok" } }) : r.abort(),
  );
  let opened: (ws: WebSocketRoute) => void = () => {};
  const recording = new Promise<WebSocketRoute>((resolve) => {
    opened = resolve;
  });
  await page.routeWebSocket(/:8100\/ws\/transcribe/, (ws) => {
    ws.onMessage((m) => {
      if (typeof m !== "string") return;
      const { type } = JSON.parse(m);
      if (type === "stop") ws.send(JSON.stringify({ type: "done", text: "" }));
      if (type !== "start") return;
      ws.send(JSON.stringify({ type: "ready" }));
      opened(ws);
    });
  });
  await page.goto("/p/p1");
  await page.getByRole("button", { name: "Ask about the paper" }).click();
  return async (message: object) => (await recording).send(JSON.stringify(message));
}

test("spoken words fill the question box, and sending ends the dictation", async ({ page }) => {
  const hear = await chat(page);
  const box = page.getByRole("textbox", { name: "Your question" });
  await box.fill("In short,");
  await page.getByRole("button", { name: "Dictate" }).click();
  await expect(page.getByRole("button", { name: "Stop dictating" })).toBeEnabled();
  await expect(box).toBeFocused();
  expect(await cues(page)).toEqual([660, 880]);
  await hear({ type: "partial", text: "what is" });
  await expect(box).toHaveValue("In short, what is");
  const text = "What is attention?";
  await hear({ type: "final", text, segment: { text, start: 0, end: 1 } });
  await expect(box).toHaveValue(`In short, ${text}`);
  await box.press("Enter");
  await expect(box).toHaveValue("");
  await expect(page.getByRole("button", { name: "Stop dictating" })).toHaveCount(0);
  await expect.poll(() => cues(page)).toEqual([660, 880, 880, 660]);
});

test("the microphone button chimes on and off", async ({ page }) => {
  await chat(page);
  await page.getByRole("button", { name: "Dictate" }).click();
  await expect.poll(() => cues(page)).toEqual([660, 880]);
  await page.getByRole("button", { name: "Stop dictating" }).click();
  await expect(page.getByRole("button", { name: "Dictate" })).toBeVisible();
  await expect.poll(() => cues(page)).toEqual([660, 880, 880, 660]);
});

test("there is no microphone without the speech service", async ({ page }) => {
  await chat(page, false);
  await expect(page.getByRole("textbox", { name: "Your question" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Dictate" })).toHaveCount(0);
});
