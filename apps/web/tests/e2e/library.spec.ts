import { expect, type Page, test } from "@playwright/test";
import { fakeApi, paper } from "./fakeApi";
import { fakeSpeech } from "./helpers";

const rows = (page: Page) => page.getByTestId("paper-table").locator("tbody tr");
const act = async (page: Page, title: string, name: string) => {
  await page.getByRole("button", { name: `Actions for ${title}` }).click();
  await page.getByRole("button", { name, exact: true }).click();
};

test("a pasted arXiv link opens the paper while it gets ready", async ({ page }) => {
  await fakeApi(page, []);
  await page.goto("/");
  await expect(page.getByText("Nothing here yet")).toBeVisible();

  await page.locator("main").getByRole("button", { name: "Add papers" }).last().click();
  await page.getByLabel("arXiv link or id").fill("hello");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator("#add-papers").getByRole("alert")).toContainText("isn't an arXiv link");

  await page.getByLabel("arXiv link or id").fill("https://arxiv.org/abs/1234.56789");
  await page.keyboard.press("Enter");
  await expect(page.locator("#add-papers")).toBeHidden();
  const details = page.getByRole("complementary", { name: "Paper details" });
  await details.getByRole("button", { name: "Open", exact: true }).click();
  await expect(page).toHaveURL(/\/p\/new$/);
  await expect(page.getByRole("button", { name: "PDF", pressed: true })).toBeVisible();
  await expect(page.locator(".textLayer span").first()).toContainText("faster sorting");
});

test("added PDFs show at once and stay in the library", async ({ page }) => {
  const api = await fakeApi(page, []);
  await page.goto("/");
  const file = (name: string) => ({
    name,
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF"),
  });
  await page.getByTestId("file").setInputFiles([file("a.pdf"), file("b.pdf")]);
  await expect(rows(page)).toHaveCount(2);
  await expect.poll(() => api.calls).toEqual(["POST /papers", "POST /papers"]);
  await page.getByTestId("file").setInputFiles(file("c.pdf"));
  await expect(rows(page)).toHaveCount(3);
  await expect(page).toHaveURL(/\/$/);
});

test("papers can be found, renamed, stopped, retried and deleted", async ({ page }) => {
  const api = await fakeApi(page, [
    paper(),
    paper({ id: "p2", title: "Other", authors: ["Grace Hopper"] }),
    paper({ id: "p3", title: "Broken", has_document: false, status: "failed", error: "Stopped" }),
  ]);
  await page.goto("/");
  await page.keyboard.press("Control+k");
  await expect(page.getByLabel("Find a paper")).toBeFocused();
  await page.getByLabel("Find a paper").fill("hopper");
  await expect(rows(page)).toHaveCount(1);
  await page.getByLabel("Find a paper").fill("");
  await expect(rows(page)).toHaveCount(3);

  await act(page, "Other", "Rename");
  await page.getByLabel("Title").fill("Better name");
  await page.getByRole("dialog").getByRole("button", { name: "Rename" }).click();
  await expect(rows(page).filter({ hasText: "Better name" })).toBeVisible();

  await act(page, "Better name", "Build a new map");
  await page.getByRole("dialog").getByRole("button", { name: "Build" }).click();
  await expect(rows(page).filter({ hasText: "Better name" })).toContainText("Mapping");
  await act(page, "Better name", "Stop");
  await expect(rows(page).filter({ hasText: "Better name" })).not.toContainText("Mapping");

  await rows(page).filter({ hasText: "Broken" }).click();
  const details = page.getByRole("complementary", { name: "Paper details" });
  await expect(details.getByText("Stopped.")).toBeVisible();
  await details.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("progressbar")).toBeVisible();

  const notices = page.getByRole("region", { name: "Notices" });
  await act(page, "Better name", "Delete");
  await expect(rows(page)).toHaveCount(2);
  await notices.getByRole("button", { name: "Undo" }).click();
  await expect(rows(page)).toHaveCount(3);
  await act(page, "Better name", "Delete");
  await expect(notices).toContainText("Moved Better name to Trash");
  await expect(rows(page)).toHaveCount(2);
  expect(api.trash.map((p) => p.id)).toEqual(["p2"]);
});

test("the status bar follows work under way and opens its paper", async ({ page }) => {
  const progress = (percent: number) => ({ stage: "extracting" as const, percent, message: "" });
  const api = await fakeApi(page, [
    paper({ id: "m", title: "Slow map", status: "extracting", progress: progress(66) }),
    paper({ id: "d", title: "Big download", status: "fetching", progress: progress(5) }),
    paper({ id: "r", title: "Done already", graph_version: 2 }),
  ]);
  await page.goto("/settings");
  const bar = page.getByRole("region", { name: "Status bar" });
  // The map counts within its own stage: 66% of the job is half the map.
  const several = bar.getByRole("button", { name: "+1 more" });
  await expect(several).toHaveText("Building the map+1 more");
  await expect(bar.getByText("Slow map")).toBeHidden();
  await expect(bar).toContainText("3 papers");

  await several.click();
  const list = page.getByRole("dialog", { name: "Work in progress" });
  await expect(list).toContainText("Slow map");
  await expect(list).toContainText("50%");
  await expect(list).toContainText("Downloading the PDF");
  await list.getByRole("button", { name: /Big download/ }).click();
  await expect(page).toHaveURL(/\/p\/d$/);
  await expect(list).toBeHidden();

  Object.assign(api.papers[1] ?? {}, { status: "ready", progress: null });
  await expect(bar.getByRole("button", { name: /Building the map Slow map/ })).toBeVisible();
  for (const p of api.papers) Object.assign(p, { status: "ready", progress: null });
  await expect(bar).toContainText("Nothing running");
});

test("a long list of work scrolls, with papers waiting their turn after those being read", async ({
  page,
}) => {
  const reading = { stage: "parsing" as const, percent: 12, message: "" };
  const waiting = { ...reading, message: "Waiting to read" };
  await fakeApi(
    page,
    Array.from({ length: 40 }, (_, i) =>
      paper({
        id: `p${i}`,
        title: `Paper ${i}`,
        status: "parsing",
        progress: i < 38 ? waiting : reading,
      }),
    ),
  );
  await page.goto("/settings");
  await page
    .getByRole("region", { name: "Status bar" })
    .getByRole("button", { name: /more/ })
    .click();
  const items = page.getByRole("dialog", { name: "Work in progress" }).getByRole("list");
  await expect(items.getByRole("listitem")).toHaveCount(40);
  await expect(items.getByRole("listitem").first()).toContainText("Reading the pagesPaper 38");
  await expect(items.getByRole("listitem").nth(2)).toContainText("Waiting to readPaper 0");
  await expect(items.getByRole("listitem").nth(2)).not.toContainText("%");
  const box = await items.evaluate((el) => ({ shown: el.clientHeight, all: el.scrollHeight }));
  expect(box.shown).toBeLessThanOrEqual(320);
  expect(box.all).toBeGreaterThan(box.shown);
});

test("a map that finishes elsewhere says so and opens from the notice", async ({ page }) => {
  const api = await fakeApi(page, [paper({ id: "m", title: "Slow map", status: "extracting" })]);
  await page.goto("/settings");
  await page.waitForTimeout(500);
  const p = api.papers[0];
  if (p) Object.assign(p, { status: "ready" });
  const notices = page.getByRole("region", { name: "Notices" });
  await expect(notices).toContainText("Map ready: Slow map");
  await notices.getByRole("button", { name: "Open" }).click();
  await expect(page).toHaveURL(/\/p\/m$/);
});

test("maps are built on request, one paper or several", async ({ page }) => {
  const unmapped = { graph_version: null };
  const api = await fakeApi(page, [
    paper({ id: "a", title: "First", ...unmapped }),
    paper({ id: "b", title: "Second", ...unmapped }),
    paper({ id: "c", title: "Mapped" }),
  ]);
  await page.goto("/");
  await expect(rows(page).filter({ hasText: "Map ready" })).toHaveCount(1);
  await expect(page.getByTestId("build-bar")).toContainText("2 papers have no map yet");

  await page.getByLabel("Choose Second").check();
  await expect(page.getByRole("toolbar", { name: "Chosen papers" })).toContainText("1 chosen");
  await page.getByRole("button", { name: "Build maps" }).click();
  await expect(rows(page).filter({ hasText: "Second" })).toContainText("Mapping");
  expect(api.calls).toContain("POST /papers/build");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("toolbar", { name: "Chosen papers" })).toHaveCount(0);

  await act(page, "First", "Build the map");
  await expect(rows(page).filter({ hasText: "First" })).toContainText("Mapping");
  expect(api.calls).toContain("POST /papers/a/extract");
  await expect(page.getByTestId("build-bar")).toHaveCount(0);
});

test("a paper without a map offers to build one beside the PDF", async ({ page }) => {
  const api = await fakeApi(page, [paper({ graph_version: null })]);
  await page.goto("/p/p1");
  await expect(page.getByTestId("no-map")).toBeVisible();
  await expect(page.locator(".textLayer span").first()).toContainText("faster sorting");
  await page.getByTestId("no-map").getByRole("button", { name: "Build the map" }).click();
  await expect(page.getByText("Your map is being built")).toBeVisible();
  expect(api.calls).toContain("POST /papers/p1/extract");
});

test("the library recovers by itself when the server comes back", async ({ page }) => {
  const api = await fakeApi(page, [paper()]);
  api.down = true;
  await page.goto("/");
  await expect(page.locator("main").getByRole("alert")).toContainText("Trying again");
  await expect(page.locator("main")).not.toContainText("All papers0");
  api.down = false;
  await expect(rows(page)).toHaveCount(1);
  await expect(page.locator("main").getByRole("alert")).toHaveCount(0);
});

test("settings choose the model and say what is not running", async ({ page }) => {
  const api = await fakeApi(page, []);
  api.status.reader_ready = false;
  await page.goto("/settings");
  const tabs = page.getByRole("tab");
  await expect(tabs).toHaveText(["Appearance", "Voice", "Connections", "Models", "Status"]);
  await expect(tabs.first()).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "Models" }).click();
  const models = page.getByRole("table", { name: "Models" });
  const follow = page.getByLabel("Chat with the mapping model");
  await expect(models.getByLabel("Maps: small")).toBeChecked();
  await models.getByLabel("Maps: large").check();
  await expect.poll(() => api.status.model).toBe("local:large");

  // Chat has no model of its own until one is ticked, so its tick follows the maps column.
  await expect(follow).toBeChecked();
  await expect(models.getByLabel("Chat: large")).toBeChecked();
  await models.getByLabel("Chat: small").check();
  await expect.poll(() => api.status.chat_model).toBe("local:small");
  await expect(follow).not.toBeChecked();
  await expect(models.getByLabel("Maps: large")).toBeChecked();
  await follow.check();
  await expect.poll(() => api.status.chat_model).toBeNull();
  await expect(models.getByLabel("Chat: large")).toBeChecked();

  const auto = page.getByLabel("Map new papers automatically");
  await expect(auto).not.toBeChecked();
  await auto.check();
  await expect.poll(() => api.status.auto_map).toBe(true);
  await expect(auto).toBeChecked();

  await page.getByRole("tab", { name: "Status" }).click();
  await expect(page).toHaveURL(/#status$/);
  await expect(page.getByText("Downloads once with the next paper")).toBeVisible();

  await page.getByRole("tab", { name: "Appearance" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-density", "comfortable");
  await page.getByRole("group", { name: "Density" }).getByText("Compact").click();
  await expect(page.locator("html")).toHaveAttribute("data-density", "compact");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-density", "compact");
  await expect(page.getByRole("tab", { name: "Appearance" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});

test("voice settings choose a voice, play a sample of it, and keep the choice", async ({
  page,
}) => {
  await fakeApi(page, []);
  const { voices } = await fakeSpeech(page, true, true);
  await page.goto("/settings#voice");
  const voice = page.getByRole("button", { name: /^Voice/ });
  await expect(voice).toBeEnabled();
  await expect(voice).toHaveAccessibleName("Voice: Heart, American English, female");
  await voice.click();
  const gallery = page.getByRole("dialog", { name: "Choose a voice" });
  await expect(gallery.getByRole("radio")).toHaveCount(2);
  await gallery.getByLabel("Find a voice").fill("male");
  await expect(gallery.getByRole("radio")).toHaveCount(1);
  await gallery.getByText("George").click();
  await expect(gallery).toBeHidden();
  await expect.poll(() => voices).toEqual(["bm_george"]);
  await expect(voice).toHaveAccessibleName("Voice: George, British English, male");
  await page.getByRole("button", { name: "Play a sample" }).click();
  await expect.poll(() => voices).toEqual(["bm_george", "bm_george"]);
  await page
    .getByRole("group", { name: /^Pause/ })
    .getByText("2 s")
    .click();
  await page.getByRole("tab", { name: "Status" }).click();
  await expect(page.getByText("Speech")).toBeVisible();
  await page.reload();
  await page.getByRole("tab", { name: "Voice" }).click();
  await expect(voice).toHaveAccessibleName(/George/);
  await expect(page.getByRole("radio", { name: "2 s" })).toBeChecked();
});

test("the voice is downloaded from settings, with progress, and can be stopped and removed", async ({
  page,
}) => {
  const api = await fakeApi(page, []);
  await page.goto("/settings#voice");
  const voices = page.getByRole("list", { name: "Voice downloads" });
  await expect(voices).toContainText("120 MB");
  await expect(page.getByRole("group", { name: "Reading speed" })).toHaveCount(0);

  await voices.getByRole("button", { name: "Download 28 voices" }).click();
  const bar = voices.getByRole("progressbar", { name: "Downloading 28 voices" });
  await expect(bar).toBeVisible();
  const voice = api.speech[0];
  if (!voice) throw new Error("no voice part");
  voice.done = 60e6;
  await expect(bar).toHaveAttribute("aria-valuenow", "50");
  await voices.getByRole("button", { name: "Stop downloading 28 voices" }).click();
  await voices.getByRole("button", { name: "Resume 28 voices" }).click();
  await expect(bar).toBeVisible();

  Object.assign(voice, { state: "ready", done: voice.size });
  await expect(page.getByRole("button", { name: /^Voice:/ })).toBeEnabled();
  await expect(page.getByRole("group", { name: "Reading speed" })).toBeVisible();

  await voices.getByRole("button", { name: "Remove 28 voices" }).click();
  await voices.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(voices.getByRole("button", { name: "Download 28 voices" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Reading speed" })).toHaveCount(0);
});

test("a download that fails says why and can be tried again", async ({ page }) => {
  const api = await fakeApi(page, []);
  const english = api.speech[1];
  if (!english) throw new Error("no dictation part");
  Object.assign(english, { done: 1e8, error: "The download stopped. Check your connection." });
  await page.goto("/settings#voice");
  const dictation = page.getByRole("list", { name: "Dictation downloads" });
  await expect(dictation.getByRole("alert")).toContainText("Check your connection");
  await expect(dictation.getByRole("button", { name: "Resume English" })).toBeEnabled();
});

test("the Zotero folder can be changed, is checked, and can go back to the default", async ({
  page,
}) => {
  await fakeApi(page, []);
  await page.goto("/settings#zotero");
  const zotero = page.getByTestId("zotero");
  await expect(zotero).toContainText("/home/me/Zotero");
  await expect(zotero.getByRole("button", { name: "Use the default" })).toHaveCount(0);

  await zotero.getByRole("button", { name: "Change" }).click();
  await zotero.getByLabel("Library folder").fill("/mnt/typo");
  await zotero.getByRole("button", { name: "Use this folder" }).click();
  await expect(zotero.getByRole("alert")).toContainText("zotero.sqlite");

  await zotero.getByLabel("Library folder").fill("/mnt/work/Zotero");
  await zotero.getByRole("button", { name: "Use this folder" }).click();
  await expect(zotero).toContainText("/mnt/work/Zotero");
  await expect(zotero).toContainText("3 papers with a PDF");

  await zotero.getByRole("button", { name: "Use the default" }).click();
  await expect(zotero).toContainText("/home/me/Zotero");
  await expect(zotero.getByRole("button", { name: "Use the default" })).toHaveCount(0);
});

test("in the desktop app the Zotero folder is picked in the system's folder dialog", async ({
  page,
}) => {
  await fakeApi(page, []);
  await page.addInitScript(() => {
    const asked: string[] = [];
    Object.assign(window, {
      asked,
      paprish: {
        api: "http://localhost:8000",
        desktop: true,
        platform: "linux",
        version: "9.9.9",
        titleBar: () => {},
        onUpdate: () => () => {},
        applyUpdate: () => {},
        chooseFolder: async (start?: string) => {
          asked.push(start ?? "");
          return "/mnt/work/Zotero";
        },
      },
    });
  });
  await page.goto("/settings#zotero");
  const zotero = page.getByTestId("zotero");
  await zotero.getByRole("button", { name: "Change" }).click();
  await expect(zotero).toContainText("/mnt/work/Zotero");
  await expect(zotero).toContainText("3 papers with a PDF");
  expect(await page.evaluate(() => (window as unknown as { asked: string[] }).asked)).toEqual([
    "/home/me/Zotero",
  ]);
  await page.goto("/settings#status");
  await expect(page.getByText("Version")).toBeVisible();
  await expect(page.getByRole("main")).toContainText("9.9.9");
});

test("a Zotero collection imports from settings and can be filtered in the library", async ({
  page,
}) => {
  const api = await fakeApi(page, [paper()]);
  await page.goto("/");
  await page.getByRole("button", { name: "Add papers" }).click();
  await page.getByRole("button", { name: "Import from Zotero" }).click();
  const zotero = page.getByTestId("zotero");
  await expect(zotero).toContainText("12 papers with a PDF");
  await expect(page.getByRole("heading", { name: "Zotero" })).toBeInViewport();
  await zotero.getByLabel("Chosen collections").check();
  await expect(zotero.getByRole("button", { name: "Import" })).toBeDisabled();
  await zotero.getByLabel("CSPs").check();
  await zotero.getByLabel("Import my Zotero highlights and comments").uncheck();
  await zotero.getByRole("button", { name: "Import" }).click();
  await expect(zotero.getByRole("status")).toContainText(
    "Added 4 papers, 2 highlights and comments",
  );
  expect(api.imports).toEqual([{ source: "computer", collections: ["C2"], annotations: false }]);

  await zotero.getByRole("link", { name: "Open the library" }).click();
  await expect(rows(page)).toHaveCount(2);
  const folders = page.getByRole("navigation", { name: "Folders" });
  await folders.getByRole("button", { name: "CSPs", exact: true }).click();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText("From Zotero");
  await folders.getByRole("button", { name: /^No folder/ }).click();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).not.toContainText("From Zotero");
});

test("a library on zotero.org connects with a private key, imports, and disconnects", async ({
  page,
}) => {
  const api = await fakeApi(page, [paper()]);
  await page.goto("/settings#zotero");
  await page.getByText("On zotero.org", { exact: true }).click();
  const zotero = page.getByTestId("zotero");
  const key = zotero.getByLabel("Private key");
  await expect(key).toHaveAttribute("type", "password");
  await key.fill("wrong-key-1");
  await zotero.getByRole("button", { name: "Connect" }).click();
  await expect(zotero.getByRole("alert")).toContainText("Zotero doesn't know this key.");
  await key.fill("right-key-123");
  await zotero.getByRole("button", { name: "Connect" }).click();
  await expect(zotero).toContainText("Connected as grace");
  await expect(zotero).toContainText("30 papers with a PDF");
  await zotero.getByRole("button", { name: "Import" }).click();
  await expect(zotero.getByRole("status")).toContainText("Added 4 papers");
  expect(api.imports).toEqual([{ source: "web", collections: [], annotations: true }]);

  await page.reload();
  await expect(page.getByRole("radio", { name: "On zotero.org" })).toBeChecked();
  await expect(zotero).toContainText("Connected as grace");
  await zotero.getByRole("button", { name: "Disconnect" }).click();
  await expect(zotero.getByLabel("Private key")).toBeVisible();
  expect(api.zoteroKey).toBeNull();
});

test("papers can be filed in folders by menu or by dragging, and new papers land in the open folder", async ({
  page,
}) => {
  const api = await fakeApi(page, [
    paper({ id: "a", title: "Alpha paper" }),
    paper({ id: "b", title: "Beta paper" }),
  ]);
  await page.goto("/");
  const folders = page.getByRole("navigation", { name: "Folders" });
  await folders.getByRole("button", { name: "New folder" }).click();
  await page.getByLabel("Folder name").fill("Reading");
  await page.getByRole("button", { name: "Create" }).click();
  expect(api.folders).toEqual(["Reading"]);
  await expect(page.getByText("No papers in this folder yet.")).toBeVisible();

  await folders.getByRole("button", { name: /^All papers/ }).click();
  await act(page, "Alpha paper", "Move to folder");
  await page.getByLabel("Folder", { exact: true }).selectOption("Reading");
  await page.getByRole("button", { name: "Move", exact: true }).click();
  await expect.poll(() => api.papers.find((p) => p.id === "a")?.collections).toEqual(["Reading"]);

  await rows(page).filter({ hasText: "Beta paper" }).dragTo(folders.getByTestId("folder"));
  await expect.poll(() => api.papers.find((p) => p.id === "b")?.collections).toEqual(["Reading"]);
  await folders.getByRole("button", { name: "Reading", exact: true }).click();
  await expect(rows(page)).toHaveCount(2);

  await rows(page)
    .filter({ hasText: "Beta paper" })
    .dragTo(folders.getByRole("button", { name: /^No folder/ }));
  await expect.poll(() => api.papers.find((p) => p.id === "b")?.collections).toEqual([]);
  await expect(rows(page)).toHaveCount(1);

  await page.getByTestId("file").setInputFiles({
    name: "new.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4"),
  });
  await expect(rows(page).filter({ hasText: "new" })).toBeVisible();
  await expect.poll(() => api.papers.find((p) => p.id === "new")?.collections).toEqual(["Reading"]);

  // Deleting a folder asks nothing; its notice can put the folder and its papers back.
  await folders.getByRole("button", { name: "Actions for folder Reading" }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect.poll(() => api.folders).toEqual([]);
  expect(api.papers.find((p) => p.id === "a")?.collections).toEqual([]);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => api.folders).toEqual(["Reading"]);
  await expect.poll(() => api.papers.find((p) => p.id === "a")?.collections).toEqual(["Reading"]);
  await expect(folders.getByRole("button", { name: "Reading", exact: true })).toBeVisible();
});

test("folders are dragged into and out of each other, with their papers", async ({ page }) => {
  const api = await fakeApi(page, [paper({ id: "a", collections: ["Robots / Sim"] })]);
  api.folders.push("Agents", "Robots", "Robots / Sim");
  await page.goto("/");
  const folders = page.getByRole("navigation", { name: "Folders" });
  const row = (name: string) =>
    folders.getByTestId("folder").filter({ has: page.getByRole("button", { name, exact: true }) });
  await row("Robots").getByRole("button", { name: "Robots", exact: true }).click();

  await row("Robots").dragTo(row("Agents"));
  await expect
    .poll(() => api.folders)
    .toEqual(["Agents", "Agents / Robots", "Agents / Robots / Sim"]);
  expect(api.papers[0]?.collections).toEqual(["Agents / Robots / Sim"]);
  await expect(page.getByRole("heading", { name: "Robots", level: 1 })).toBeVisible();

  // A folder cannot go into one of its own.
  await row("Agents").dragTo(row("Robots"));
  expect(api.folders).toContain("Agents / Robots");

  await row("Robots").hover();
  await page.mouse.down();
  await page.mouse.move(60, 400, { steps: 4 });
  const top = folders.getByTestId("folder-top");
  await top.hover();
  await top.hover();
  await page.mouse.up();
  await expect.poll(() => api.folders).toEqual(["Agents", "Robots", "Robots / Sim"]);
  await expect(top).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).last().click();
  await expect.poll(() => api.folders).toContain("Agents / Robots");

  const actions = folders.getByRole("button", { name: "Actions for folder Robots" });
  await expect(actions).toHaveCount(1);
  await actions.click();
  await page.getByRole("button", { name: "Move", exact: true }).click();
  await page.getByLabel("Into").selectOption({ label: "The top level" });
  await page.getByRole("dialog").getByRole("button", { name: "Move", exact: true }).click();
  await expect.poll(() => api.folders).toEqual(["Agents", "Robots", "Robots / Sim"]);
});

test("a folder cannot take the name of another", async ({ page }) => {
  const api = await fakeApi(page, [
    paper({ id: "a", collections: ["One"] }),
    paper({ id: "b", collections: ["Two"] }),
  ]);
  api.folders.push("One", "Two");
  await page.goto("/");
  await page.getByRole("button", { name: "Actions for folder One" }).click();
  await page.getByRole("button", { name: "Rename", exact: true }).click();
  await page.getByLabel("Folder name").fill("Two");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toContainText("already has a folder named Two");
  expect(api.folders).toEqual(["One", "Two"]);
  await page.getByLabel("Folder name").fill("One");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("adding a paper again puts it in the open folder and keeps its others", async ({ page }) => {
  const api = await fakeApi(page, [paper({ id: "a", collections: ["Thesis"] })]);
  api.folders.push("Reading", "Thesis");
  await page.route("**/papers", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 201, json: { paper: api.papers[0], job_id: null } })
      : route.fallback(),
  );
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Folders" })
    .getByRole("button", { name: "Reading", exact: true })
    .click();
  await page.getByTestId("file").setInputFiles({
    name: "again.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4"),
  });
  await expect.poll(() => api.papers[0]?.collections).toEqual(["Thesis", "Reading"]);
});

test("choosing papers stays within the open folder and what is shown", async ({ page }) => {
  const api = await fakeApi(page, [
    paper({ id: "a", title: "Alpha", collections: ["One"] }),
    paper({ id: "b", title: "Beta", collections: ["Two"] }),
    paper({ id: "c", title: "Gamma", collections: ["Two"] }),
  ]);
  api.folders.push("One", "Two");
  await page.goto("/");
  const folder = (name: string) =>
    page.getByRole("navigation", { name: "Folders" }).getByRole("button", { name, exact: true });
  const bar = page.getByRole("toolbar", { name: "Chosen papers" });
  const every = page.getByRole("checkbox", { name: "Choose all" });
  await folder("One").click();
  await page.getByRole("checkbox", { name: "Choose Alpha" }).check({ force: true });
  await expect(every).toBeChecked();
  await folder("Two").click();
  await expect(bar).toHaveCount(0);

  await page.getByRole("checkbox", { name: "Choose Beta" }).check({ force: true });
  await expect(every).not.toBeChecked();
  await expect(every).toBeChecked({ indeterminate: true });
  await every.check();
  await expect(bar).toContainText("2 chosen");

  // An open list takes the first Escape; the choice goes with the next.
  await page.getByRole("radio", { name: "List" }).check({ force: true });
  await page.getByRole("button", { name: /^Sort papers/ }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("radio", { name: "Newest first" })).toBeHidden();
  await expect(bar).toContainText("2 chosen");
  await page.keyboard.press("Escape");
  await expect(bar).toHaveCount(0);
});

test("a move that partly fails says how many, and shows the papers that moved", async ({
  page,
}) => {
  const api = await fakeApi(page, [
    paper({ id: "a", title: "Alpha" }),
    paper({ id: "b", title: "Beta" }),
  ]);
  api.folders.push("One");
  await page.route("**/papers/b", (route) =>
    route.request().method() === "PATCH"
      ? route.fulfill({ status: 500, json: { detail: "The disk is full." } })
      : route.fallback(),
  );
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Folders" })
    .getByRole("button", { name: /^No folder/ })
    .click();
  await page.getByRole("checkbox", { name: "Choose Alpha" }).check({ force: true });
  await page.getByRole("checkbox", { name: "Choose Beta" }).check();
  await page.getByRole("button", { name: "Move to a folder" }).click();
  await page.getByLabel("Folder", { exact: true }).selectOption("One");
  await page.getByRole("button", { name: "Move", exact: true }).click();
  await expect(page.locator("main").getByRole("alert")).toHaveText(
    "Couldn't move 1 of 2 papers: The disk is full.",
  );
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText("Beta");
  await expect(page.getByRole("toolbar", { name: "Chosen papers" })).toContainText("1 chosen");
});

test("keys on a row's own controls never open its paper", async ({ page }) => {
  await fakeApi(page, [paper({ id: "a", title: "Alpha paper" })]);
  await page.goto("/");
  await page.getByRole("button", { name: "Actions for Alpha paper" }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Move to folder" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Move to folder" })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  await page.keyboard.press("Escape");
  await rows(page).first().focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/p\/a$/);
});

test("the library's header controls keep clear of each other in a narrow window", async ({
  page,
}) => {
  await fakeApi(page, [paper()]);
  await page.goto("/");
  await page.getByRole("radio", { name: "Gallery" }).check({ force: true });
  await page.getByTestId("paper-gallery").getByRole("listitem").click();
  for (const width of [1440, 1280, 1000, 900]) {
    await page.setViewportSize({ width, height: 700 });
    // The row settles over a few frames after the window changes.
    await expect(async () => {
      const add = await page.getByRole("button", { name: "Add papers" }).boundingBox();
      const sort = await page.getByRole("button", { name: /^Sort papers/ }).boundingBox();
      if (!add || !sort) throw new Error("a control is missing");
      expect(add.x + add.width).toBeLessThanOrEqual(sort.x);
    }).toPass({ timeout: 5000 });
  }
});

test("a column's edge follows the pointer and moves no other column", async ({ page }) => {
  await fakeApi(page, [paper({ id: "a", title: "Alpha paper" })]);
  await page.goto("/");
  const cell = (name: string) =>
    page.getByTestId("paper-table").getByRole("columnheader", { name, exact: true });
  const box = async (name: string) => {
    const b = await cell(name).boundingBox();
    if (!b) throw new Error(`no ${name} column`);
    return { left: b.x, right: b.x + b.width, width: b.width };
  };
  const drag = async (name: string, by: number) => {
    const before = await box(name);
    await page.mouse.move(before.right, 110);
    await page.mouse.down();
    for (const part of [0.3, 0.7, 1]) {
      await page.mouse.move(before.right + by * part, 110);
      const now = await box(name);
      expect(Math.abs(now.right - (before.right + by * part))).toBeLessThan(2);
      expect(Math.abs(now.left - before.left)).toBeLessThan(2);
    }
    await page.mouse.up();
    expect(Math.abs((await box(name)).right - (before.right + by))).toBeLessThan(2);
  };
  await drag("Authors", 60);
  const authors = await box("Authors");
  await drag("Title", -120);
  await drag("Title", 80);
  expect(Math.abs((await box("Authors")).width - authors.width)).toBeLessThan(2);
  await page.reload();
  expect(Math.abs((await box("Authors")).width - authors.width)).toBeLessThan(2);
});

test("the table view sorts by any column, remembers it, and opens a paper on double-click", async ({
  page,
}) => {
  await fakeApi(page, [
    paper({ id: "a", title: "Alpha paper", year: 2019, authors: ["Ada Lovelace", "B"] }),
    paper({ id: "b", title: "Beta paper", year: 2024, authors: ["Grace Hopper"] }),
    paper({ id: "c", title: "Gamma paper", year: null }),
  ]);
  await page.goto("/");
  await page.getByRole("radio", { name: "List" }).check({ force: true });
  await expect(page.getByTestId("papers").getByRole("listitem")).toHaveCount(3);
  await page.getByRole("radio", { name: "Table" }).check({ force: true });
  const table = page.getByTestId("paper-table");
  const titles = () => table.locator("tbody tr td:nth-child(2)").allInnerTexts();
  await expect(table.locator("tbody tr")).toHaveCount(3);
  await expect(table).toContainText("Lovelace et al.");

  await table.getByRole("button", { name: "Year" }).click();
  expect(await titles()).toEqual(["Alpha paper", "Beta paper", "Gamma paper"]);
  await table.getByRole("button", { name: "Year" }).click();
  expect(await titles()).toEqual(["Beta paper", "Alpha paper", "Gamma paper"]);
  await expect(table.getByRole("columnheader", { name: "Year" })).toHaveAttribute(
    "aria-sort",
    "descending",
  );

  await page.reload();
  await expect(page.getByRole("radio", { name: "Table" })).toBeChecked();
  await expect(page.getByTestId("paper-table").locator("tbody tr td:nth-child(2)")).toHaveText([
    "Beta paper",
    "Alpha paper",
    "Gamma paper",
  ]);
  await page.getByTestId("paper-table").getByText("Alpha paper", { exact: true }).dblclick();
  await expect(page).toHaveURL(/\/p\/a$/);
});

test("the list and gallery sort from a menu, on the same order as the table, and table columns reorder", async ({
  page,
}) => {
  await fakeApi(page, [
    paper({ id: "a", title: "Alpha paper", year: 2019 }),
    paper({ id: "b", title: "Beta paper", year: 2024 }),
    paper({ id: "c", title: "Gamma paper", year: 2021 }),
  ]);
  await page.goto("/");
  await page.getByRole("radio", { name: "List" }).check({ force: true });
  const listed = page.getByTestId("papers").getByRole("listitem");
  await expect(listed).toHaveCount(3);

  await page.getByRole("button", { name: /^Sort papers/ }).click();
  await page.getByRole("radio", { name: "Year" }).check({ force: true });
  await expect(page.getByRole("button", { name: /^Sort papers/ })).toHaveAccessibleName(
    "Sort papers: Year, oldest first",
  );
  await expect(listed.locator(":scope > div > button[title]")).toHaveText([
    "Alpha paper",
    "Gamma paper",
    "Beta paper",
  ]);
  await page.getByRole("radio", { name: "Newest first" }).check({ force: true });
  await expect(listed.locator(":scope > div > button[title]")).toHaveText([
    "Beta paper",
    "Gamma paper",
    "Alpha paper",
  ]);
  await page.keyboard.press("Escape");

  await page.getByRole("radio", { name: "Table" }).check({ force: true });
  const table = page.getByTestId("paper-table");
  await expect(table.getByRole("columnheader", { name: "Year" })).toHaveAttribute(
    "aria-sort",
    "descending",
  );
  await expect(page.getByRole("button", { name: /^Sort papers/ })).toHaveCount(0);

  const headers = () => table.locator("thead th").allInnerTexts();
  const before = (await headers()).filter(Boolean);
  expect(before.indexOf("Type")).toBeLessThan(before.indexOf("Authors"));
  await table.getByRole("columnheader", { name: "Year" }).click({ button: "right" });
  const type = page.getByRole("checkbox", { name: "Type" });
  await expect(type).toBeFocused();
  await type.press("Alt+ArrowDown");
  await expect(type).toBeFocused();

  const names = async () => (await page.locator("[data-column]").allInnerTexts()).join();
  const order = await names();
  const spots = await page.locator("[data-column]").all();
  const from = await spots[0]?.locator("span").first().boundingBox();
  const far = await spots[3]?.boundingBox();
  if (!from || !far) throw new Error("no column rows");
  const x = from.x + from.width / 2;
  await page.mouse.move(x, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, far.y + far.height - 4, { steps: 12 });
  await expect.poll(names).not.toBe(order);
  await page.mouse.move(x, from.y + 4, { steps: 12 });
  await expect.poll(names).toBe(order);
  await page.mouse.up();
  await page.keyboard.press("Escape");
  const after = (await headers()).filter(Boolean);
  expect(after.indexOf("Type")).toBeGreaterThan(after.indexOf("Authors"));
  await page.reload();
  await expect(
    page.getByTestId("paper-table").getByRole("columnheader", { name: "Type" }),
  ).toBeVisible();
  const kept = (await page.getByTestId("paper-table").locator("thead th").allInnerTexts()).filter(
    Boolean,
  );
  expect(kept.indexOf("Type")).toBeGreaterThan(kept.indexOf("Authors"));
});

test("the details pane shows the abstract and links the DOI", async ({ page }) => {
  await fakeApi(page, [
    paper({ abstract: "We sort fast and well.", doi: "10.1/sorted", graph_version: null }),
    paper({ id: "p2", title: "Bare paper" }),
  ]);
  await page.goto("/");
  await rows(page).filter({ hasText: "A small paper" }).click();
  const details = page.getByRole("complementary", { name: "Paper details" });
  await expect(details.getByRole("region", { name: "Abstract" })).toContainText("We sort fast");
  await expect(details.getByRole("button", { name: "Show more" })).toHaveCount(0);
  await expect(details.getByRole("link", { name: "10.1/sorted" })).toHaveAttribute(
    "href",
    "https://doi.org/10.1/sorted",
  );
  await expect(details.getByRole("button", { name: "Build map" })).toBeVisible();

  await rows(page).filter({ hasText: "Bare paper" }).click();
  await expect(details.getByRole("region", { name: "Abstract" })).toHaveCount(0);
  await expect(details.getByRole("button", { name: "Abstract" })).toHaveCount(0);
});

test("the details pane stays shut until a paper is chosen, closes from its own button, and its menu is never clipped", async ({
  page,
}) => {
  await fakeApi(page, [paper({ graph_version: 2 })]);
  await page.goto("/");
  const details = page.locator('aside[aria-label="Paper details"]');
  await expect(rows(page)).toHaveCount(1);
  await expect(details).toBeEmpty();
  await expect(details.locator("xpath=ancestor::div[@inert]")).toHaveCount(1);

  await rows(page).first().click();
  await expect(details.getByRole("button", { name: "Open", exact: true })).toBeVisible();
  await details.getByRole("button", { name: "Close details" }).click();
  await expect(details).toBeEmpty();
  await expect(details.locator("xpath=ancestor::div[@inert]")).toHaveCount(1);

  await rows(page).first().click();
  await details.getByRole("button", { name: "More actions" }).click();
  const item = page.getByRole("button", { name: "Delete", exact: true });
  await expect(item).toBeVisible();
  const box = await item.boundingBox();
  if (!box) throw new Error("menu item has no box");
  const view = page.viewportSize() ?? { width: 0, height: 0 };
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(view.width);
  const top = await page.evaluate(
    ({ x, y }) => document.elementFromPoint(x, y)?.closest("button")?.textContent ?? "",
    { x: box.x + box.width / 2, y: box.y + box.height / 2 },
  );
  expect(top).toContain("Delete");
});

test("a question across the library cites papers, and a citation opens its paper", async ({
  page,
}) => {
  const api = await fakeApi(page, [paper({ graph_version: 2 })]);
  await page.goto("/");
  await page.getByRole("button", { name: "Library Agent" }).click();
  const panel = page.getByRole("region", { name: "Library Agent" });
  await expect(panel.getByRole("textbox", { name: "Your question" })).toBeFocused();
  await page.keyboard.type("Which paper sorts fastest?");
  await page.keyboard.press("Enter");
  await expect(panel.getByTestId("library-answer")).toHaveText(/One paper sorts fast\s*1/);
  expect(api.asked).toContainEqual({ library: "Which paper sorts fastest?" });
  await expect(panel.getByRole("article").getByTitle("local:small, from 1 paper")).toHaveText(
    "small",
  );
  await expect(panel.getByRole("list", { name: "Papers cited" })).toContainText("A small paper");
  const log = panel.locator("[aria-live]").first();
  expect(await log.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  await expect(panel).not.toContainText("Let me look");
  await panel.getByText("Looked things up 1 time").click();
  const step = panel.getByRole("list", { name: "Look-ups" }).getByRole("button");
  await expect(panel.getByRole("list", { name: "Look-ups" })).toContainText(
    "Searched inside the papers",
  );
  await expect(step).toHaveText(/“sort”\s*3 sentences from 1 paper/);
  await step.click();
  await expect(panel.getByText("Our method sorts faster.")).toBeVisible();
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await panel.getByRole("button", { name: "Copy answer" }).click();
  await expect(panel.getByRole("button", { name: "Copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    "One paper sorts fast [1].\n\nSources\n[1] A small paper, p. 2",
  );

  await panel.getByTestId("library-answer").getByRole("button", { name: /1/ }).click();
  await expect(page).toHaveURL(/\/p\/p1$/);
  await expect(page.locator(".mark-focus").first()).toBeVisible();
});

test("a new library conversation offers questions, centred, that are sent when pressed", async ({
  page,
}) => {
  const api = await fakeApi(page, [paper({ graph_version: 2 })]);
  await page.goto("/");
  await page.getByRole("button", { name: "Library Agent" }).click();
  const panel = page.getByRole("region", { name: "Library Agent" });
  const starters = panel.getByRole("list", { name: "Questions to start with" });
  await expect(starters.getByRole("button")).toHaveCount(3);
  const [outer, inner] = [await panel.boundingBox(), await starters.boundingBox()];
  if (!outer || !inner) throw new Error("not drawn");
  expect(Math.abs(inner.x + inner.width / 2 - (outer.x + outer.width / 2))).toBeLessThanOrEqual(8);
  await starters.getByRole("button", { name: "Where do my papers disagree?" }).click();
  await expect(panel.getByTestId("library-answer")).toBeVisible();
  await expect(starters).toBeHidden();
  expect(api.asked).toContainEqual({ library: "Where do my papers disagree?" });
});

test("with no papers, a new library conversation says to add one", async ({ page }) => {
  await fakeApi(page, []);
  await page.goto("/");
  await page.getByRole("button", { name: "Library Agent" }).click();
  const panel = page.getByRole("region", { name: "Library Agent" });
  await expect(panel.getByText("Add a paper to the library first.")).toBeVisible();
  await expect(panel.getByRole("list", { name: "Questions to start with" })).toHaveCount(0);
});

test("a library answer can be listened to, and closing the pane stops it", async ({ page }) => {
  await fakeApi(page, [paper({ graph_version: 2 })]);
  const { read } = await fakeSpeech(page, true, true);
  await page.goto("/");
  await page.getByRole("button", { name: "Library Agent" }).click();
  const panel = page.getByRole("region", { name: "Library Agent" });
  const box = panel.getByRole("textbox", { name: "Your question" });
  await box.fill("Which sorts fastest?");
  await page.keyboard.press("Enter");
  await panel.getByRole("button", { name: "Listen" }).click();
  await expect.poll(() => read).toEqual(["One paper sorts fast."]);
  const player = page.getByRole("toolbar", { name: "Reading aloud" });
  const at = await player.boundingBox();
  const composer = await box.evaluate(
    (el) => el.closest(".border-edge")?.getBoundingClientRect().top ?? 0,
  );
  expect(composer - ((at?.y ?? 0) + (at?.height ?? 0))).toBeCloseTo(20, 0);
  await panel.getByRole("article").getByRole("button", { name: "Stop reading aloud" }).click();
  await expect(player).toHaveCount(0);

  await panel.getByRole("button", { name: "Listen" }).click();
  await expect(player).toBeVisible();
  await panel.getByRole("button", { name: "Close", exact: true }).click();
  await expect(player).toHaveCount(0);
});

test("library conversations are kept, followed up, switched, renamed and deleted", async ({
  page,
}) => {
  const api = await fakeApi(page, [paper({ graph_version: 2 })]);
  await page.goto("/");
  await page.getByRole("button", { name: "Library Agent" }).click();
  const panel = page.getByRole("region", { name: "Library Agent" });
  const box = panel.getByRole("textbox", { name: "Your question" });
  for (const q of ["Which sorts fastest?", "Which uses least memory?"]) {
    await box.fill(q);
    await page.keyboard.press("Enter");
    await expect(panel.getByRole("article", { name: q })).toBeVisible();
  }
  expect(api.libraryAnswers.map((a) => a.thread_id)).toEqual(["lt1", "lt1"]);

  await panel.getByRole("button", { name: "New conversation" }).click();
  await expect(panel.getByRole("article")).toHaveCount(0);
  await box.fill("Which is newest?");
  await page.keyboard.press("Enter");
  await expect(panel.getByRole("article", { name: "Which is newest?" })).toBeVisible();
  expect(api.libraryThreads.map((t) => t.title)).toEqual([
    "Which is newest?",
    "Which sorts fastest?",
  ]);

  await page.reload();
  await page.getByRole("button", { name: "Library Agent" }).click();
  await expect(panel.getByRole("article")).toHaveCount(1);
  await panel.getByRole("button", { name: "Which is newest?" }).click();
  const list = panel.getByRole("dialog", { name: "Conversations" });
  await list.getByRole("button", { name: /^Which sorts fastest/ }).click();
  await expect(panel.getByTestId("library-answer")).toHaveCount(2);

  await panel.getByRole("button", { name: "Answer again" }).click();
  await expect(panel.getByRole("article", { name: "Which uses least memory?" })).toBeVisible();
  await expect(panel.getByRole("article")).toHaveCount(2);
  expect(api.libraryAnswers.filter((a) => a.thread_id === "lt1")).toHaveLength(2);

  await panel.getByRole("button", { name: "Which sorts fastest?" }).click();
  await list.getByRole("button", { name: "Rename Which sorts fastest?" }).click();
  await list.getByRole("textbox", { name: "Conversation name" }).fill("Speed");
  await page.keyboard.press("Enter");
  await expect.poll(() => api.libraryThreads.find((t) => t.id === "lt1")?.title).toBe("Speed");

  await page.keyboard.press("Escape");
  await panel.getByRole("button", { name: "Delete this conversation" }).click();
  await panel.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(panel.getByRole("article", { name: "Which is newest?" })).toBeVisible();
  expect(api.libraryThreads.map((t) => t.id)).toEqual(["lt2"]);
});

test("papers the assistant finds outside the library are added from their card", async ({
  page,
}) => {
  const api = await fakeApi(page, [paper({ graph_version: 2 })]);
  await page.goto("/");
  await page.getByRole("button", { name: "Library Agent" }).click();
  const box = page.getByRole("textbox", { name: "Your question" });
  await box.fill("Find newer work on sorting");
  await box.press("Enter");
  const cards = page.getByRole("list", { name: "Papers to read" }).getByRole("listitem");
  await expect(cards).toHaveCount(2);
  const radix = cards.filter({ hasText: "Radix sorting at scale" });
  await expect(radix).toContainText("Bo Li, Cy Ng et al. · 2025 · cited by 1,200");
  await expect(radix).toContainText("It pushes the same sorting idea to GPUs.");
  await expect(radix.getByRole("link", { name: "See it on arXiv" })).toHaveAttribute(
    "href",
    "https://arxiv.org/abs/2501.00001",
  );
  await expect(cards.nth(1).getByRole("button", { name: "Open" })).toBeVisible();

  await radix.getByRole("button", { name: "Add", exact: true }).click();
  await expect(radix.getByRole("button", { name: "Open" })).toBeVisible();
  expect(api.papers[0]?.id).toBe("new");
  await expect(rows(page)).toHaveCount(2);
  await radix.getByRole("button", { name: "Open" }).click();
  await expect(page).toHaveURL(/\/p\/new$/);
});

test("a question asked before the conversations load is not lost to them", async ({ page }) => {
  await fakeApi(page, [paper()]);
  let load = () => {};
  const held = new Promise<void>((r) => {
    load = r;
  });
  await page.route("**/library/threads", async (route) => {
    await held;
    await route.fallback();
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Library Agent" }).click();
  await page.getByRole("textbox", { name: "Your question" }).fill("How fast?");
  await page.keyboard.press("Enter");
  const panel = page.getByRole("region", { name: "Library Agent" });
  await expect(panel.getByTestId("library-answer")).toBeVisible();
  load();
  await page.waitForTimeout(300);
  await expect(panel.getByTestId("library-answer")).toBeVisible();
});

test("a library question the model fails on says why", async ({ page }) => {
  const api = await fakeApi(page, [paper()]);
  api.reply = { error: "No paper in the library mentions those words. Try other words." };
  await page.goto("/");
  await page.getByRole("button", { name: "Library Agent" }).click();
  await expect(page.getByRole("textbox", { name: "Your question" })).toBeFocused();
  await page.keyboard.type("zebras");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("region", { name: "Library Agent" }).getByRole("alert"),
  ).toContainText("No paper in the library mentions those words");
  await expect(page.getByRole("textbox", { name: "Your question" })).toHaveValue("zebras");
});

test("the library's answers scroll into view only while the reader is at the end", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 560 });
  await fakeApi(page, [paper()]);
  await page.goto("/");
  await page.getByRole("button", { name: "Library Agent" }).click();
  const panel = page.getByRole("region", { name: "Library Agent" });
  const box = panel.getByRole("textbox", { name: "Your question" });
  const answers = panel.getByTestId("library-answer");
  for (const n of [1, 2, 3, 4, 5]) {
    await box.fill(`Question ${n}?`);
    await box.press("Enter");
    await expect(answers).toHaveCount(n);
  }
  await expect(answers.last()).toBeInViewport();

  let finish = () => {};
  const held = new Promise<void>((r) => {
    finish = r;
  });
  await page.route("**/library/ask", async (route) => {
    await held;
    await route.fallback();
  });
  await box.fill("Question 6?");
  await box.press("Enter");
  await expect(panel.getByText("Searching the library")).toBeInViewport();
  const first = panel.getByRole("article", { name: "Question 1?" }).getByText("Question 1?");
  await first.scrollIntoViewIfNeeded();
  finish();
  await expect(answers).toHaveCount(6);
  await expect(first).toBeInViewport();
  await expect(answers.last()).not.toBeInViewport();
});

test("a paper is renamed by clicking its title, and the pane's header stays out of the scroll", async ({
  page,
}) => {
  const api = await fakeApi(page, [paper({ graph_version: 2 })]);
  await page.goto("/");
  const details = page.locator('aside[aria-label="Paper details"]');
  await rows(page).first().click();
  const title = details.getByRole("heading", { name: "A small paper" });
  await expect(title).toBeVisible();
  const scrolls = (el: Element | null): boolean => {
    for (let at = el; at; at = at.parentElement)
      if (getComputedStyle(at).overflowY === "auto") return true;
    return false;
  };
  expect(await title.evaluate(scrolls)).toBe(false);
  expect(await details.getByText("Authors", { exact: true }).evaluate(scrolls)).toBe(true);

  await title.getByRole("button").click();
  const box = details.getByRole("textbox", { name: "Title" });
  await box.fill("A better name");
  await box.dispatchEvent("keydown", { key: "Enter", isComposing: true });
  await expect(box).toBeVisible();
  await box.press("Enter");
  await expect(details.getByRole("heading", { name: "A better name" })).toBeVisible();
  await expect.poll(() => api.papers[0]?.title).toBe("A better name");
});

test("a provider connects with a key, offers its models with their context, and joins the model list", async ({
  page,
}) => {
  const api = await fakeApi(page, []);
  await page.goto("/settings#providers");
  await page.getByRole("button", { name: "Connect a provider" }).click();
  const form = page.getByRole("form", { name: "Connect a provider" });
  await expect(form.getByLabel("Anthropic")).toBeChecked();
  await expect(form.getByRole("link", { name: "Get a key from Anthropic" })).toHaveAttribute(
    "href",
    "https://keys.test/",
  );

  await form.getByRole("button", { name: "Find models" }).click();
  await expect(form.getByRole("alert")).toHaveText("Add an API key first");
  await form.getByLabel("API key").fill("sk-wrong");
  await form.getByRole("button", { name: "Find models" }).click();
  await expect(form.getByRole("alert")).toHaveText("The provider turned the key down.");

  await form.getByLabel("API key").fill("sk-ant-1234");
  await form.getByRole("button", { name: "Find models" }).click();
  const models = form.getByRole("list", { name: "Models" });
  await expect(models.getByRole("listitem")).toHaveCount(2);
  await expect(models).toContainText("1M context");
  await expect(form.getByRole("button", { name: "Connect", exact: true })).toBeDisabled();
  await models.getByLabel(/Claude Opus 5.5/).check();
  await expect(form).toContainText("1 of 2 chosen");
  await form.getByRole("button", { name: "Connect", exact: true }).click();

  const connected = page.getByRole("list", { name: "Connected providers" });
  await expect(connected).toContainText("key ending 1234");
  await expect(connected).toContainText("1 model");
  await expect(page.getByText("sk-ant-1234")).toHaveCount(0);
  await page.getByRole("tab", { name: "Models" }).click();
  const maps = page.getByRole("table", { name: "Models" });
  const opus = maps.getByLabel("Maps: Claude Opus 5.5");
  await expect(opus).toBeVisible();
  await expect(maps.getByText("Anthropic, paid · 1M context")).toBeVisible();
  await opus.check();
  await expect.poll(() => api.status.model).toBe("anthropic:claude-opus-5-5");

  await page.getByRole("tab", { name: "Connections" }).click();
  await connected.getByRole("button", { name: "Change Anthropic" }).click();
  const change = page.getByRole("form", { name: "Change Anthropic" });
  await expect(change.getByLabel("API key")).toHaveAttribute(
    "placeholder",
    "Stored key ending 1234",
  );
  await change.getByRole("button", { name: "Find models" }).click();
  await change
    .getByRole("list", { name: "Models" })
    .getByLabel(/Claude Haiku 5.5/)
    .check();
  await change.getByRole("button", { name: "Save" }).click();
  await expect(connected).toContainText("2 models");
  expect(api.keys.at(-1)).toBeNull();

  await connected.getByRole("button", { name: "Remove Anthropic" }).click();
  await connected.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(connected).toHaveCount(0);
  await page.getByRole("tab", { name: "Models" }).click();
  await expect(opus).toHaveCount(0);
});

test("a key and what was found with it stay with their provider", async ({ page }) => {
  await fakeApi(page, []);
  let answer = () => {};
  const held = new Promise<void>((r) => {
    answer = r;
  });
  await page.route("**/settings/providers/models", async (route) => {
    await held;
    await route.fallback();
  });
  await page.goto("/settings#providers");
  await page.getByRole("button", { name: "Connect a provider" }).click();
  const form = page.getByRole("form", { name: "Connect a provider" });
  await form.getByLabel("API key").fill("sk-ant-1234");
  await form.getByRole("button", { name: "Find models" }).click();
  await form.getByLabel("OpenAI", { exact: true }).check();
  await expect(form.getByLabel("API key")).toHaveValue("");
  const late = page.waitForResponse("**/settings/providers/models");
  answer();
  await late;
  await expect(form.getByRole("button", { name: "Find models" })).toBeEnabled();
  await page.waitForTimeout(200);
  await expect(form.getByRole("list", { name: "Models" })).toHaveCount(0);
});

test("an agent connects after a check, and its models build maps and answer questions", async ({
  page,
}) => {
  const api = await fakeApi(page, []);
  await page.goto("/settings#agents");
  await page.getByRole("button", { name: "Connect an agent" }).click();
  const form = page.getByRole("form", { name: "Connect an agent" });
  await expect(form.getByLabel("Claude Code")).toBeChecked();
  await expect(form.getByLabel("Command")).toHaveValue("claude-agent-acp");
  await expect(form).toContainText("npm install -g claude-agent-acp");

  await form.getByLabel("OpenCode").check();
  await expect(form.getByLabel("Command")).toHaveValue("opencode acp");
  await form.getByLabel("Command").fill("missing acp");
  await form.getByRole("button", { name: "Check" }).click();
  await expect(form.getByRole("alert")).toContainText("not installed");
  await form.getByLabel("Command").fill("opencode acp");
  await form.getByRole("button", { name: "Check" }).click();
  await expect(form.getByRole("status")).toHaveText("OpenCode 1.4.0 answered.");
  await form.getByRole("button", { name: "Connect", exact: true }).click();

  const connected = page.getByRole("list", { name: "Connected agents" });
  await expect(connected).toContainText("opencode acp");
  await page.getByRole("tab", { name: "Models" }).click();
  const models = page.getByRole("table", { name: "Models", exact: true });
  await models.getByLabel("Chat: OpenCode").check();
  await expect.poll(() => api.status.chat_model).toBe("opencode:agent");

  const unfold = models.getByRole("button", { name: "OpenCode's models" });
  await expect(models.getByLabel("Maps: Qwen3 VL")).toHaveCount(0);
  await unfold.click();
  await models.getByLabel("Maps: Qwen3 VL").check();
  await expect.poll(() => api.status.model).toBe("opencode:ollama/qwen3vl:latest");
  await expect(models.getByLabel("Maps: Big Pickle")).toBeVisible();
  const left = async (label: string) => (await models.getByLabel(label).boundingBox())?.x;
  expect(await left("Chat: Qwen3 VL")).toBeCloseTo((await left("Chat: small")) ?? 0, 0);
  const wide = await models.boundingBox();
  expect((wide?.x ?? 0) + (wide?.width ?? 0)).toBeLessThan(1440);

  // Folded, an agent still shows the model in use.
  await unfold.click();
  await expect(models.getByLabel("Maps: Big Pickle")).toHaveCount(0);
  await expect(models.getByLabel("Maps: Qwen3 VL")).toBeChecked();
  await page.getByRole("searchbox", { name: "Find a model" }).fill("pickle");
  await expect(models.getByLabel("Maps: Big Pickle")).toBeVisible();
  await expect(models.getByLabel("Maps: small")).toHaveCount(0);

  await page.getByRole("tab", { name: "Connections" }).click();
  await connected.getByRole("button", { name: "Remove OpenCode" }).click();
  await connected.getByRole("button", { name: "Remove", exact: true }).click();
  await page.getByRole("tab", { name: "Models" }).click();
  await expect(page.getByLabel("Chat with the mapping model")).toBeChecked();
  await expect(models.getByLabel("Maps: small")).toBeChecked();
  expect(api.status.chat_model).toBeNull();
});

test("a paper opens where it was left, and the library shows how far it was read", async ({
  page,
}) => {
  await fakeApi(page, [paper({ graph_version: 2 })]);
  await page.goto("/p/p1");
  await page
    .getByRole("group", { name: "Windows" })
    .getByRole("button", { name: "PDF", exact: true })
    .click();
  const at = page.getByLabel("Page", { exact: true });
  await expect(page.locator(".textLayer").first()).toBeVisible();
  await at.fill("2");
  await at.press("Enter");
  await expect(at).toHaveValue("2");
  await page.waitForTimeout(500);

  await page.reload();
  await expect(page.getByLabel("Page", { exact: true })).toHaveValue("2");

  await page.goto("/");
  await expect(page.getByRole("progressbar", { name: "Read to the end" })).toBeVisible();
});

test("each paper's icon says what kind of work it is", async ({ page }) => {
  await fakeApi(page, [
    paper({ kind: "conference-paper" }),
    paper({ id: "p2", title: "Draft", kind: "preprint" }),
    paper({ id: "p3", title: "Long work", kind: "thesis" }),
  ]);
  await page.goto("/");
  for (const label of ["Conference paper", "Preprint", "Thesis"])
    await expect(page.getByTitle(label, { exact: true })).toBeVisible();
});

test("the library chat proposes moving a paper, and moves it only on Apply", async ({ page }) => {
  const api = await fakeApi(page, [paper({ graph_version: 2, collections: ["Sorting"] })]);
  await page.goto("/");
  await page.getByRole("button", { name: "Library Agent" }).click();
  const panel = page.getByRole("region", { name: "Library Agent" });
  await page.keyboard.type("Move the sorting paper to Robotics");
  await page.keyboard.press("Enter");
  const card = panel.getByRole("region", { name: "Proposed changes" });
  await expect(card).toContainText(/Move 1 paper\s*Sorting\s*to\s*Robotics/);
  await expect(card.getByRole("button", { name: "A small paper" })).toBeVisible();
  await expect(card).toContainText("Nothing changes until you apply it.");
  await expect(panel.getByRole("article").getByTitle("local:small", { exact: true })).toBeVisible();
  expect(api.papers[0]?.collections).toEqual(["Sorting"]);

  await card.getByRole("button", { name: "Apply" }).click();
  await expect(card).toContainText("Changes made");
  expect(api.papers[0]?.collections).toEqual(["Robotics"]);
  const folders = page.getByRole("navigation", { name: "Folders" });
  await expect(folders.getByRole("button", { name: /Robotics/ }).first()).toBeVisible();

  await card.getByRole("button", { name: "Undo" }).click();
  await expect(card).toContainText("Changes undone");
  expect(api.papers[0]?.collections).toEqual(["Sorting"]);
});

test("every row of the sidebar is as wide as the next", async ({ page }) => {
  await fakeApi(page, [paper({ folder: "Robots" } as Parameters<typeof paper>[0])]);
  await page.goto("/");
  const rows = page.getByRole("navigation", { name: "Folders" });
  const right = async (name: string) => {
    const b = await rows.getByRole("button", { name, exact: true }).first().boundingBox();
    return b ? Math.round(b.x + b.width) : -1;
  };
  const edge = await right("Notes");
  for (const name of ["All papers", "Duplicates", "Trash"]) expect(await right(name)).toBe(edge);
});

test("the notes view shows notes made while another tab was open", async ({ page }) => {
  const api = await fakeApi(page, [paper()]);
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Folders" })
    .getByRole("button", { name: "Notes" })
    .click();
  const notes = page.getByRole("main", { name: "Notes" });
  await expect(notes).toContainText("No notebooks yet");
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(notes).toBeHidden();
  api.notebooks.p1 = {
    id: "nb",
    paper_id: "p1",
    title: "",
    doc: { type: "doc", content: [] },
    text: "Check the proof",
    version: 1,
    created_at: "",
    updated_at: "2026-12-15T11:00:00Z",
  };
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(notes).toContainText("Check the proof");
});
