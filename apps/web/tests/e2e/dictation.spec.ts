import { expect, type Page, test, type WebSocketRoute } from "@playwright/test";
import { fakeApi, paper } from "./fakeApi";

test.use({
  permissions: ["microphone"],
  launchOptions: {
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
  },
});

const cues = (page: Page) => page.evaluate(() => (window as unknown as { tones: number[] }).tones);

/** Three seconds of silence, long enough to see a reading under way. */
function silence(seconds = 3, rate = 24000) {
  const data = rate * seconds * 2;
  const wav = Buffer.alloc(44 + data);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + data, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(data, 40);
  return wav;
}

async function chat(page: Page, ready = true, voice = false) {
  const read: string[] = [];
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
    ready ? r.fulfill({ json: { ready, status: "ok", speech: { ready: voice } } }) : r.abort(),
  );
  await page.route("**/localhost:8100/v1/audio/speech", (r) => {
    read.push(r.request().postDataJSON().input);
    return r.fulfill({ body: silence(), contentType: "audio/wav" });
  });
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
  const hear = async (message: object) => (await recording).send(JSON.stringify(message));
  return Object.assign(hear, { read });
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

test.describe("reading answers aloud", () => {
  const box = (page: Page) => page.getByRole("textbox", { name: "Your question" });
  const answer = (page: Page) => page.getByTestId("answer");

  async function askAloud(page: Page, hear: (m: object) => Promise<void>) {
    await page.getByRole("button", { name: "Dictate" }).click();
    const text = "How fast is it?";
    await hear({ type: "final", text, segment: { text, start: 0, end: 1 } });
    await expect(box(page)).toHaveValue(text);
    await box(page).press("Enter");
    await expect(answer(page)).toContainText("It sorts quickly");
  }

  test("any answer can be read aloud and stopped, without its citation marks", async ({ page }) => {
    const hear = await chat(page, true, true);
    await box(page).fill("How fast is it?");
    await box(page).press("Enter");
    await expect(answer(page)).toContainText("It sorts quickly");
    expect(hear.read).toEqual([]);

    await answer(page).hover();
    await answer(page).getByRole("button", { name: "Listen" }).click();
    const stop = answer(page).getByRole("button", { name: "Stop reading aloud" });
    await expect(stop).toBeVisible();
    expect(hear.read).toEqual(["It sorts quickly."]);
    await page.mouse.move(0, 0);
    await expect(stop).toBeVisible();
    await stop.click();
    await answer(page).hover();
    await expect(answer(page).getByRole("button", { name: "Listen" })).toBeVisible();
  });

  test("a spoken question's answer is read aloud, and dictating again stops it", async ({
    page,
  }) => {
    const hear = await chat(page, true, true);
    await askAloud(page, hear);
    const stop = answer(page).getByRole("button", { name: "Stop reading aloud" });
    await expect(stop).toBeVisible();
    expect(hear.read).toEqual(["It sorts quickly."]);
    await page.getByRole("button", { name: "Dictate" }).click();
    await expect(stop).toHaveCount(0);
  });

  test("the setting keeps spoken questions silent", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("paprish.speak-spoken", "off"));
    const hear = await chat(page, true, true);
    await askAloud(page, hear);
    await page.waitForTimeout(500);
    expect(hear.read).toEqual([]);
  });

  test("there is no speaker button while the voice is not ready", async ({ page }) => {
    const hear = await chat(page, true, false);
    await askAloud(page, hear);
    await answer(page).hover();
    await expect(answer(page).getByRole("button", { name: "Copy answer" })).toBeVisible();
    await expect(answer(page).getByRole("button", { name: "Listen" })).toHaveCount(0);
    expect(hear.read).toEqual([]);
  });
});
