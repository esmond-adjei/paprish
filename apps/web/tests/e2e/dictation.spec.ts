import { expect, type Page, test, type WebSocketRoute } from "@playwright/test";
import { fakeApi, paper } from "./fakeApi";
import { fakeSpeech, openWindow } from "./helpers";

test.use({
  permissions: ["microphone"],
  launchOptions: {
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
  },
});

type Heard = { type: string; text?: string; [key: string]: unknown };

const cues = (page: Page) => page.evaluate(() => (window as unknown as { tones: number[] }).tones);

async function chat(page: Page, ready = true, voice = false) {
  await page.addInitScript(() => {
    const tones: number[] = [];
    Object.assign(window, { tones });
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (when?: number) {
      tones.push(this.frequency.value);
      start.call(this, when);
    };
  });
  const api = await fakeApi(page, [paper({ graph_version: 2 })]);
  const { read } = await fakeSpeech(page, ready, voice);
  // Each recording is its own socket; the latest one is the one being spoken into.
  const sockets: WebSocketRoute[] = [];
  let heard: string[] = [];
  let opened: () => void = () => {};
  let recording = new Promise<void>((resolve) => {
    opened = resolve;
  });
  await page.routeWebSocket(/\/speech\/ws\/transcribe/, (ws) => {
    ws.onMessage((m) => {
      if (typeof m !== "string") return;
      const { type } = JSON.parse(m);
      if (type === "stop") ws.send(JSON.stringify({ type: "done", text: heard.join(" ") }));
      if (type !== "start") return;
      heard = [];
      ws.send(JSON.stringify({ type: "ready" }));
      sockets.push(ws);
      opened();
      recording = new Promise<void>((resolve) => {
        opened = resolve;
      });
    });
  });
  await page.goto("/p/p1");
  await openWindow(page, "Chat");
  const hear = async (message: Heard) => {
    if (!sockets.length) await recording;
    if (message.type === "final" && message.text) heard.push(message.text);
    sockets.at(-1)?.send(JSON.stringify(message));
  };
  return Object.assign(hear, { read, opens: () => sockets.length, asked: api.asked });
}

test("spoken words fill the question box, and sending ends the dictation, with a chime on and off", async ({
  page,
}) => {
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
  // The model is told the question was spoken, so it can read misheard terms as the paper's.
  await expect
    .poll(() => hear.asked.at(-1))
    .toMatchObject({ question: `In short, ${text}`, spoken: true });
  await expect.poll(() => cues(page)).toEqual([660, 880, 880, 660]);
});

test("Send now stops the dictation and sends what was said at once", async ({ page }) => {
  const hear = await chat(page);
  const box = page.getByRole("textbox", { name: "Your question" });
  await page.getByRole("button", { name: "Dictate" }).click();
  await expect(page.getByRole("button", { name: "Stop dictating" })).toBeEnabled();
  const text = "Why does it work?";
  await hear({ type: "final", text, segment: { text, start: 0, end: 1 } });
  await expect(box).toHaveValue(text);
  await page.getByRole("button", { name: "Send now" }).click();
  await expect.poll(() => hear.asked.at(-1)).toMatchObject({ question: text, spoken: true });
  await expect(box).toHaveValue("");
  await expect(page.getByRole("button", { name: "Stop dictating" })).toHaveCount(0);
});

test("dictating shows the microphone's level, and throwing the words away puts the box back", async ({
  page,
}) => {
  const hear = await chat(page);
  const box = page.getByRole("textbox", { name: "Your question" });
  await box.fill("Before");
  await page.getByRole("button", { name: "Dictate" }).click();
  await expect(box).toHaveAttribute("placeholder", "Listening…");
  await expect(page.locator("canvas[aria-hidden]")).toBeVisible();
  await hear({ type: "partial", text: "and after" });
  await expect(box).toHaveValue("Before and after");
  await page.screenshot({ path: ".cache/shots/dictating.png" });
  await page.getByRole("button", { name: "Throw away what was said" }).click();
  await expect(box).toHaveValue("Before");
  await expect(page.getByRole("button", { name: "Dictate" })).toBeVisible();
});

test("there is no microphone without the speech service", async ({ page }) => {
  await chat(page, false);
  await expect(page.getByRole("textbox", { name: "Your question" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Dictate" })).toHaveCount(0);
});

test.describe("reading answers aloud", () => {
  const box = (page: Page) => page.getByRole("textbox", { name: "Your question" });
  const answer = (page: Page) => page.getByTestId("answer");

  async function askAloud(page: Page, hear: (m: Heard) => Promise<void>) {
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
    expect(hear.asked.at(-1)).toMatchObject({ question: "How fast is it?", spoken: false });

    await answer(page).hover();
    await answer(page).getByRole("button", { name: "Listen" }).click();
    const stop = answer(page).getByRole("button", { name: "Stop reading aloud" });
    await expect(stop).toBeVisible();
    expect(hear.read).toEqual(["It sorts quickly."]);
    const controls = page.getByRole("toolbar", { name: "Reading aloud" });
    await expect(controls).toBeVisible();
    const composer = await box(page).evaluate(
      (el) => el.closest(".border-edge")?.getBoundingClientRect().top ?? 0,
    );
    const at = await controls.boundingBox();
    expect(composer - ((at?.y ?? 0) + (at?.height ?? 0))).toBeCloseTo(20, 0);
    await page.mouse.move(0, 0);
    await expect(stop).toBeVisible();
    await stop.click();
    await expect(page.getByRole("toolbar", { name: "Reading aloud" })).toHaveCount(0);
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

  test("leaving a conversation while its answer is read as it is written ends the reading", async ({
    page,
  }) => {
    // Route handlers answer in one go, so an answer that never finishes is made in the page.
    await page.addInitScript(() => {
      const real = window.fetch;
      window.fetch = async (input, init) => {
        if (!String(input).endsWith("/papers/p1/chat")) return real(input, init);
        const { question } = JSON.parse(String(init?.body));
        const message = { id: "q", paper_id: "p1", chat_id: "c", role: "user", content: question };
        const body = new ReadableStream({
          start(c) {
            const say = (e: object) =>
              c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(e)}\n\n`));
            say({ kind: "question", message });
            say({ kind: "text", text: "It sorts quickly. It needs little memory. And" });
            init?.signal?.addEventListener("abort", () =>
              c.error(new DOMException("left", "AbortError")),
            );
          },
        });
        return new Response(body);
      };
    });
    const hear = await chat(page, true, true);
    await askAloud(page, hear);
    const player = page.getByRole("toolbar", { name: "Reading aloud" });
    await expect(player).toBeVisible();
    await page.getByRole("button", { name: "New conversation" }).click();
    await expect(player).toHaveCount(0);
    await expect(page.getByRole("tab", { name: /reading aloud/ })).toHaveCount(0);
  });

  test("a spoken question to the library is answered aloud too", async ({ page }) => {
    const hear = await chat(page, true, true);
    await page.getByRole("button", { name: "Close Chat" }).click();
    await page.getByRole("button", { name: "Library Agent" }).click();
    await page.getByRole("button", { name: "Dictate" }).click();
    await expect(page.getByRole("button", { name: "Stop dictating" })).toBeEnabled();
    const text = "Which sorts fastest?";
    await hear({ type: "final", text, segment: { text, start: 0, end: 1 } });
    await expect(box(page)).toHaveValue(text);
    await box(page).press("Enter");
    await expect.poll(() => hear.read).toEqual(["One paper sorts fast."]);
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

  test("hands-free: a pause sends the question, the answer is read, and the microphone opens again", async ({
    page,
  }) => {
    const hear = await chat(page, true, true);
    await page.getByRole("button", { name: "Talk hands-free" }).click();
    const live = page.getByRole("group", { name: "Talking hands-free" });
    await expect(live).toContainText("Listening…");
    await expect(page.getByRole("textbox", { name: "Your question" })).toHaveCount(0);
    const text = "How fast is it?";
    await hear({ type: "final", text, segment: { text, start: 0, end: 1 } });
    await expect(live).toContainText(text);
    await page.screenshot({ path: ".cache/shots/hands-free.png" });
    await expect(answer(page)).toContainText("It sorts quickly");
    await expect.poll(() => hear.read).toEqual(["It sorts quickly."]);
    await expect(live).toContainText("Speaking…");
    // The fake voice reads for three seconds, then the next turn begins.
    await expect.poll(() => hear.opens(), { timeout: 10_000 }).toBe(2);
    await expect(live).toContainText("Listening…");
    await live.getByRole("button", { name: "Mute the microphone" }).click();
    await expect(live).toContainText("Muted");
    await live.getByRole("button", { name: "End" }).click();
    await expect(live).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Dictate" })).toBeVisible();
  });
});

test("dictation listens in the language chosen from those the speech model hears", async ({
  page,
}) => {
  await fakeApi(page, [paper({ graph_version: 2 })]);
  await fakeSpeech(page);
  let languages = ["en"];
  await page.route("**/localhost:8000/speech/health", (r) =>
    r.fulfill({ json: { ready: true, status: "ok", languages } }),
  );
  const starts: unknown[] = [];
  await page.routeWebSocket(/\/speech\/ws\/transcribe/, (ws) => {
    ws.onMessage((m) => {
      if (typeof m !== "string") return;
      const message = JSON.parse(m);
      if (message.type !== "start") return;
      starts.push(message.language);
      ws.send(JSON.stringify({ type: "ready" }));
    });
  });

  await page.goto("/settings#voice");
  const choice = page.getByRole("combobox", { name: "Dictation language" });
  await expect(choice).toBeDisabled();

  languages = ["en", "fr", "de"];
  await page.reload();
  await expect(choice).toBeEnabled();
  await choice.selectOption({ label: "French" });

  await page.goto("/p/p1");
  await openWindow(page, "Chat");
  await page.getByRole("button", { name: "Dictate" }).click();
  await expect.poll(() => starts).toEqual(["fr"]);
});

test("words spoken into the notes land at the cursor, and the notes can be read aloud", async ({
  page,
}) => {
  await fakeApi(page, [paper({ graph_version: 2 })]);
  const { read } = await fakeSpeech(page, true, true);
  let socket: WebSocketRoute | null = null;
  await page.routeWebSocket(/\/speech\/ws\/transcribe/, (ws) => {
    ws.onMessage((m) => {
      if (typeof m !== "string") return;
      const { type } = JSON.parse(m);
      if (type === "start") {
        socket = ws;
        ws.send(JSON.stringify({ type: "ready" }));
      }
      // The last words were still unsettled when the reader stopped, so only the full text has them.
      if (type === "stop")
        ws.send(JSON.stringify({ type: "done", text: "use a heap and then sort" }));
    });
  });
  await page.goto("/p/p1");
  await openWindow(page, "Notes");
  const notes = page.getByRole("textbox", { name: "Notes on the paper" });
  await notes.click();
  await page.keyboard.type("Idea: ");

  await page.getByRole("button", { name: "Dictate into the notes" }).click();
  await expect(page.getByRole("button", { name: "Stop dictating" })).toBeEnabled();
  await expect.poll(() => socket !== null).toBe(true);
  const say = (message: object) => socket?.send(JSON.stringify(message));
  const text = "use a heap";
  say({ type: "final", text, segment: { text, start: 0, end: 1 } });
  await expect(notes).toContainText("Idea: use a heap");
  say({ type: "partial", text: "and then" });
  await expect(page.getByText("Listening… and then")).toBeVisible();
  const notesPanel = page.getByRole("region", { name: "Notes" }).last();
  await expect(notesPanel.locator("canvas[aria-hidden]")).toBeVisible();
  await notesPanel.screenshot({ path: ".cache/shots/notes-dictating.png" });
  await page.getByRole("button", { name: "Stop dictating" }).click();
  await expect(notesPanel.locator("canvas[aria-hidden]")).toHaveCount(0);
  await expect(notes).toContainText("Idea: use a heap and then sort");
  await expect(page.getByText(/Listening…/)).toHaveCount(0);

  await page.getByRole("button", { name: "Read the notes aloud" }).click();
  await expect.poll(() => read.join(" ")).toContain("Idea: use a heap and then sort");
});
