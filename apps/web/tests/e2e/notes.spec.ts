import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import { PDFDict, PDFDocument, PDFName } from "pdf-lib";
import { type FakeApi, fakeApi, paper } from "./fakeApi";
import { openWindow } from "./helpers";

const line = (page: Page, text: string) => page.locator(".textLayer span", { hasText: text });
const editor = (page: Page) => page.getByRole("textbox", { name: "Notes on the paper" });

async function selectLine(page: Page, text: string) {
  const r = await line(page, text).boundingBox();
  if (!r) throw new Error("no such line");
  await page.mouse.move(r.x + 1, r.y + r.height / 2);
  await page.mouse.down();
  await page.mouse.move(r.x + r.width - 1, r.y + r.height / 2, { steps: 6 });
  await page.mouse.up();
}

test.describe("notes", () => {
  let api: FakeApi;

  test.beforeEach(async ({ page }) => {
    api = await fakeApi(page, [paper({ graph_version: 2 })]);
    await page.goto("/p/p1");
    await expect(page.locator(".mark-map").first()).toBeVisible();
  });

  test("the notebook saves as you type, with Markdown shortcuts, blocks and maths, and comes back", async ({
    page,
  }) => {
    await openWindow(page, "Notes");
    await editor(page).click();
    await page.keyboard.type("# Ideas\nCost is $c_i$ here.\n- one\n");
    await page.keyboard.press("Enter");
    await page.keyboard.type("/check");
    await expect(page.getByRole("option", { name: "Checklist" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await page.keyboard.press("Enter");
    await page.keyboard.type("read the proof");

    await expect(editor(page).getByRole("heading", { name: "Ideas" })).toBeVisible();
    await expect(editor(page).locator(".katex")).toBeVisible();
    await expect(editor(page).getByRole("checkbox")).toBeVisible();
    await expect.poll(() => api.notebooks.p1?.text).toContain("- [ ] read the proof");
    expect(api.notebooks.p1?.text).toContain("# Ideas\n\nCost is $c_i$ here.\n\n- one");
    await expect(page.getByRole("status").filter({ hasText: /^Saved$/ })).toBeAttached();

    const saved = api.notebooks.p1?.version;
    await page.reload();
    await expect(editor(page).getByRole("heading", { name: "Ideas" })).toBeVisible();
    await expect(editor(page)).toContainText("read the proof");
    // Opening the notes is not an edit.
    await page.waitForTimeout(1200);
    expect(api.notebooks.p1?.version).toBe(saved);

    // Nor is it something to undo.
    await editor(page).click();
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(1200);
    expect(api.notebooks.p1?.version).toBe(saved);
    await expect(editor(page)).toContainText("read the proof");
  });

  test("empty notes show only the buttons that have something to act on", async ({ page }) => {
    await openWindow(page, "Notes");
    const panel = page.getByRole("region", { name: "Notes", exact: true });
    const copy = panel.getByRole("button", { name: "Copy the notes as Markdown" });
    const save = panel.getByRole("button", { name: "Download the notes" });
    await expect(editor(page)).toBeEditable();
    await expect(copy).toHaveCount(0);
    await expect(save).toHaveCount(0);
    await editor(page).fill("A thought");
    await expect(copy).toBeVisible();
    await expect(save).toBeVisible();
    await editor(page).fill("");
    await expect(copy).toHaveCount(0);
  });

  test("selected text goes into the notes as a quote that opens its passage and outlives its highlight", async ({
    page,
  }) => {
    await selectLine(page, "Plain words");
    await page.getByRole("button", { name: "To notes" }).click();
    const quote = page.locator(".note-quote");
    await expect(quote).toContainText("Plain words for the reader");
    await expect(quote).toContainText("Page 1");
    expect(api.notes[0]).toMatchObject({ kind: "highlight", color: "yellow" });
    await expect.poll(() => JSON.stringify(api.notebooks.p1?.doc ?? {})).toContain("paperQuote");
    expect(api.notebooks.p1?.text).toContain("> Plain words for the reader");

    await quote.getByRole("button").click();
    await expect(page.locator(".mark-focus").first()).toBeVisible();

    api.notes = [];
    await page.reload();
    await expect(page.locator(".note-quote")).toContainText("its highlight was deleted");
    await expect(page.locator(".note-quote")).toContainText("Plain words for the reader");
  });

  test("a highlight dragged from the sidebar lands in the notes as a quote", async ({ page }) => {
    await selectLine(page, "Plain words");
    await page.getByRole("button", { name: "Highlight in green" }).click();
    await page.getByRole("button", { name: "Highlights", exact: true }).click();
    await openWindow(page, "Notes");
    await expect(editor(page)).toBeVisible();
    await page
      .getByRole("complementary")
      .getByRole("button", { name: /Plain words/ })
      .dragTo(editor(page));
    await expect(page.locator(".note-quote")).toContainText("Plain words for the reader");
    await expect.poll(() => api.notebooks.p1?.text).toContain("> Plain words for the reader");
  });

  test("a save from a window behind another is refused, and the newer notes shown", async ({
    page,
  }) => {
    await openWindow(page, "Notes");
    await editor(page).click();
    await page.keyboard.type("Mine");
    await expect.poll(() => api.notebooks.p1?.version).toBe(1);
    const other = api.notebooks.p1;
    if (!other) throw new Error("not saved");
    api.notebooks.p1 = {
      ...other,
      version: 2,
      doc: {
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text: "Theirs" }] }],
      },
      text: "Theirs",
    };
    await page.keyboard.type(" and more");
    await expect(page.getByText("You changed these notes in another window")).toBeVisible();
    await expect(editor(page)).toHaveText("Theirs");
    expect(api.notebooks.p1?.version).toBe(2);
  });

  test("notes typed while the server is away are saved once it is back", async ({ page }) => {
    await openWindow(page, "Notes");
    await editor(page).click();
    api.down = true;
    await page.keyboard.type("Typed while away");
    const alert = page.getByRole("region", { name: "Notes", exact: true }).getByRole("alert");
    await expect(alert).toContainText("Trying again");
    api.down = false;
    await expect.poll(() => api.notebooks.p1?.text).toContain("Typed while away");
    await expect(alert).toHaveCount(0);
  });

  test("the paper's highlights and notebook save together as Markdown, and print as a page of their own", async ({
    page,
  }) => {
    await selectLine(page, "Plain words");
    await page.getByRole("button", { name: "To notes" }).click();
    await expect(page.locator(".note-quote")).toBeVisible();
    // The cursor waits below the new quote.
    await expect(editor(page)).toBeFocused();
    await page.keyboard.type("Worth a second read. Cost is $c_i$ here.");
    await expect.poll(() => api.notebooks.p1?.text).toContain("Worth a second read.");
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.getByRole("button", { name: "Copy the notes as Markdown" }).click();
    await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Copy the notes as Markdown" })).toBeVisible();
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download the notes" }).click();
    await page.getByRole("button", { name: "Notes as Markdown", exact: true }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe("A small paper.md");
    const text = await readFile((await file.path()) ?? "", "utf8");
    expect(text).toMatch(/^# A small paper\n\n\[Open in Paprish\]\(http:\/\/[^)]+\/p\/p1\)/);
    expect(text).toContain("## Highlights\n\n> Plain words for the reader");
    expect(text).toContain("## Notes\n\n> Plain words for the reader");
    expect(text).toContain("Worth a second read.");

    await page.evaluate(() => {
      window.print = () => {
        const root = document.querySelector(".print-root");
        Object.assign(window, {
          printed: {
            text: root?.textContent,
            maths: root?.querySelectorAll(".katex").length,
            editable: root?.querySelectorAll("[contenteditable]").length,
            title: document.title,
            shown: root ? getComputedStyle(root).display : null,
          },
        });
      };
    });
    await page.getByRole("button", { name: "Download the notes" }).click();
    await page.getByRole("button", { name: "Notes as PDF…" }).click();
    const printed = await page.evaluate(
      () => (window as unknown as { printed: Record<string, unknown> }).printed,
    );
    expect(printed.text).toContain("Highlights");
    expect(printed.text).toContain("Plain words for the reader");
    expect(printed.text).toContain("Cost is");
    expect(printed.maths).toBe(1);
    expect(printed.editable).toBe(0);
    expect(printed.title).toBe("A small paper - notes");
    // On screen the copy stays hidden; only print shows it.
    expect(printed.shown).toBe("none");
  });

  test("the paper downloads with its highlights as PDF annotations", async ({ page }) => {
    await selectLine(page, "Plain words");
    await page.getByRole("button", { name: "Comment", exact: true }).click();
    await page.getByRole("textbox", { name: "Comment" }).fill("Check this");
    await page.getByRole("button", { name: "Close comment" }).click();
    await expect.poll(() => api.notes[0]?.comment).toBe("Check this");
    await openWindow(page, "Notes");
    await expect(editor(page)).toBeVisible();

    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download the PDF" }).click();
    await page.getByRole("button", { name: "PDF with my highlights" }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe("A small paper - highlighted.pdf");
    const pdf = await PDFDocument.load(await readFile((await file.path()) ?? ""));
    const annots = (pdf.getPage(0).node.Annots()?.asArray() ?? []).map((ref) =>
      pdf.context.lookup(ref, PDFDict),
    );
    expect(annots).toHaveLength(1);
    expect(annots[0]?.get(PDFName.of("Subtype"))).toBe(PDFName.of("Highlight"));
  });
});

test("the library gathers every notebook and highlight, with filters, and opens each", async ({
  page,
}) => {
  const api = await fakeApi(page, [
    paper({ graph_version: 2 }),
    paper({ id: "p2", title: "Another paper", graph_version: null }),
  ]);
  const box = { page: 2, x0: 72, y0: 90, x1: 300, y1: 102 };
  api.notes = [
    {
      id: "h1",
      paper_id: "p1",
      page: 2,
      bboxes: [box],
      quote: "A result worth keeping",
      color: "green",
      comment: "Check this #later",
      created_at: "",
      updated_at: "2026-12-14T10:00:00Z",
    },
    {
      id: "h2",
      paper_id: "p2",
      page: 1,
      bboxes: [box],
      quote: "Something red",
      color: "red",
      comment: "",
      created_at: "",
      updated_at: "2026-12-13T10:00:00Z",
    },
  ];
  api.notebooks.p1 = {
    id: "nb",
    paper_id: "p1",
    title: "",
    doc: { type: "doc", content: [] },
    text: "# Ideas\n\nSorting is $O(n)$ here. #method",
    version: 1,
    created_at: "",
    updated_at: "2026-12-15T10:00:00Z",
  };
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Folders" })
    .getByRole("button", { name: "Notes" })
    .click();
  const view = page.getByRole("main", { name: "Notes" });
  // Notebooks come first; highlights have their own view.
  await expect(view.getByRole("region")).toHaveCount(1);
  await expect(view.getByRole("region").first()).toHaveAccessibleName("A small paper");
  await expect(view.locator(".katex")).toBeVisible();
  await expect(view).not.toContainText("Something red");

  await view.getByRole("searchbox", { name: "Find in notes" }).fill("sorting");
  await expect(view).toContainText("Sorting is");
  await view.getByRole("searchbox", { name: "Find in notes" }).fill("");

  // A notebook links to its paper's highlights.
  await view.getByRole("button", { name: "See its 1 highlight" }).click();
  await expect(view.getByRole("radio", { name: "Highlights" })).toBeChecked();
  await expect(view.getByRole("region")).toHaveCount(1);
  await expect(view).toContainText("A result worth keeping");
  await view
    .getByRole("navigation", { name: "Papers with notes" })
    .getByRole("button", { name: /^Every paper/ })
    .click();
  await expect(view.getByRole("region")).toHaveCount(2);

  await view.getByRole("button", { name: "Only red highlights" }).click();
  await expect(view.getByRole("region")).toHaveCount(1);
  await expect(view).toContainText("Something red");
  await view.getByRole("button", { name: "Only red highlights" }).click();

  await view.getByRole("button", { name: "#later", exact: true }).click();
  await expect(view.getByRole("region")).toHaveCount(1);
  await expect(view).toContainText("A result worth keeping");
  await expect(view).not.toContainText("Something red");
  await view.getByRole("button", { name: "#later", exact: true }).click();

  await view.getByRole("button", { name: /A result worth keeping/ }).click();
  await expect(page).toHaveURL(/\/p\/p1$/);
  await expect(page.locator(".mark-focus").first()).toBeVisible();

  await page.goto("/");
  await page.getByRole("button", { name: "A small paper", exact: true }).first().click();
  await expect(page).toHaveURL(/\/p\/p1$/);
  await expect(page.getByRole("textbox", { name: "Notes on the paper" })).toBeVisible();
});

test("a card in the library's notes shows its pictures and downloads by itself", async ({
  page,
}) => {
  const api = await fakeApi(page, [paper(), paper({ id: "p2", title: "Another paper" })]);
  const path = "/papers/p1/notebook/pictures/0000000000000001.png";
  api.notebooks.p1 = {
    id: "n1",
    paper_id: "p1",
    title: "",
    doc: {},
    version: 1,
    created_at: "",
    text: `My own words\n\n![Cut from page 3](${path})`,
    updated_at: "2026-12-14T10:00:00Z",
  };
  api.notes = [
    {
      id: "h1",
      paper_id: "p1",
      page: 2,
      bboxes: [{ page: 2, x0: 72, y0: 90, x1: 300, y1: 102 }],
      quote: "A result worth keeping",
      color: "green",
      comment: "",
      created_at: "",
      updated_at: "2026-12-14T10:00:00Z",
    },
  ];
  await page.addInitScript(() => {
    window.print = () => {
      const root = document.querySelector(".print-root");
      document.body.dataset.printed = root?.textContent ?? "";
    };
  });
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Folders" })
    .getByRole("button", { name: "Notes" })
    .click();
  const card = page.getByRole("region", { name: "A small paper" });
  const picture = card.getByRole("img", { name: "Cut from page 3" });
  await expect(picture).toHaveAttribute("src", `http://localhost:8000${path}`);
  await expect
    .poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);

  const menu = card.getByRole("button", { name: "Download the notes on A small paper" });
  await menu.click();
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    card.getByRole("button", { name: "Notes as Markdown" }).click(),
  ]);
  expect(file.suggestedFilename()).toBe("A small paper.md");
  const text = await readFile(await file.path(), "utf8");
  expect(text).toContain("My own words");
  expect(text).toContain("A result worth keeping");

  await menu.click();
  await card.getByRole("button", { name: "Notes as PDF…" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-printed", /worth keeping.*My own words/);
});

test("a notes search ranks the hits and opens the notebook at the block it found", async ({
  page,
}) => {
  const api = await fakeApi(page, [paper({ graph_version: 2 })]);
  const para = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
  api.notebooks.p1 = {
    id: "nb",
    paper_id: "p1",
    title: "",
    doc: {
      type: "doc",
      content: [
        para("First thoughts"),
        ...Array.from({ length: 40 }, (_, i) => para(`Filler ${i}`)),
        para("Radix beats comparison sorts here"),
      ],
    },
    text: "First thoughts\n\nRadix beats comparison sorts here",
    version: 1,
    created_at: "",
    updated_at: "2026-12-15T10:00:00Z",
  };
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Folders" })
    .getByRole("button", { name: "Notes" })
    .click();
  const view = page.getByRole("main", { name: "Notes" });
  await view.getByRole("searchbox", { name: "Find in notes" }).fill("radix");
  const hit = view.getByRole("button", { name: /Radix beats comparison sorts here.*In the notes/ });
  await expect(hit).toBeVisible();
  await expect(view).not.toContainText("First thoughts");
  await hit.click();

  await expect(page).toHaveURL(/\/p\/p1$/);
  const editor = page.getByRole("textbox", { name: "Notes on the paper" });
  await expect(editor).toBeFocused();
  const found = editor.getByText("Radix beats comparison sorts here");
  await expect(found).toBeInViewport();
  expect(await page.evaluate(() => window.getSelection()?.anchorNode?.textContent)).toBe(
    "Radix beats comparison sorts here",
  );
});

test("every note in the library downloads as a Markdown zip and as JSON", async ({ page }) => {
  const api = await fakeApi(page, [paper({ graph_version: 2 })]);
  api.notes = [
    {
      id: "h1",
      paper_id: "p1",
      page: 2,
      bboxes: [{ page: 2, x0: 1, y0: 2, x1: 3, y1: 4 }],
      quote: "A result worth keeping",
      color: "green",
      comment: "",
      created_at: "",
      updated_at: "",
    },
  ];
  api.notebooks.p1 = {
    id: "nb",
    paper_id: "p1",
    title: "",
    doc: { type: "doc", content: [] },
    text: "# Ideas",
    version: 1,
    created_at: "",
    updated_at: "",
  };
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Folders" })
    .getByRole("button", { name: "Notes" })
    .click();
  const view = page.getByRole("main", { name: "Notes" });

  await view.getByRole("button", { name: "Download every note" }).click();
  const [zipped] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: /Markdown, zip/ }).click(),
  ]);
  expect(zipped.suggestedFilename()).toMatch(/^Paprish notes \d{4}-\d\d-\d\d\.zip$/);
  const { strFromU8, unzipSync } = await import("fflate");
  const files = unzipSync(new Uint8Array(await readFile(await zipped.path())));
  const [name, bytes] = Object.entries(files)[0] ?? [];
  expect(name).toMatch(/^Paprish notes [\d-]+\/A small paper\.md$/);
  const md = strFromU8(bytes ?? new Uint8Array());
  expect(md).toContain("> A result worth keeping (page 2)");
  expect(md).toContain("## Notes\n\n# Ideas");

  await view.getByRole("button", { name: "Download every note" }).click();
  const [json] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Everything (JSON)" }).click(),
  ]);
  const everything = JSON.parse(await readFile(await json.path(), "utf8"));
  expect(everything.papers[0].notebook.markdown).toBe("# Ideas");
  expect(everything.papers[0].highlights[0].color).toBe("green");
});

test("a part of a page cut out, or a picture pasted, goes into the notes", async ({ page }) => {
  const api = await fakeApi(page, [paper({ graph_version: 2 })]);
  await page.goto("/p/p1");
  await openWindow(page, "Notes");
  const notes = page.getByRole("textbox", { name: "Notes on the paper" });
  await expect(notes).toBeEditable();

  await page.getByRole("button", { name: "Cut out part of a page" }).click();
  const r = await page.locator(".textLayer span", { hasText: "Plain words" }).first().boundingBox();
  if (!r) throw new Error("no such line");
  await page.mouse.move(r.x - 4, r.y - 4);
  await page.mouse.down();
  await page.mouse.move(r.x + 120, r.y + r.height + 30, { steps: 4 });
  await page.mouse.up();
  const menu = page.getByRole("dialog", { name: "The part you cut out" });
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await menu.getByRole("button", { name: "Copy image" }).click();
  await expect(menu.getByRole("button", { name: "Copied" })).toBeVisible();
  const saved = page.waitForEvent("download");
  await menu.getByRole("button", { name: "Download" }).click();
  expect((await saved).suggestedFilename()).toBe("A small paper - page 1.png");
  await expect(menu).toHaveCount(0);

  await page.getByRole("button", { name: "Cut out part of a page" }).click();
  await page.mouse.move(r.x - 4, r.y - 4);
  await page.mouse.down();
  await page.mouse.move(r.x + 120, r.y + r.height + 30, { steps: 4 });
  await page.mouse.up();
  await menu.getByRole("button", { name: "To notes" }).click();
  const cut = notes.locator("img").first();
  await expect(cut).toHaveAttribute(
    "src",
    "http://localhost:8000/papers/p1/notebook/pictures/0000000000000001.png",
  );
  await expect(cut).toHaveAttribute("alt", "Cut from page 1");
  await expect
    .poll(() => api.notebooks.p1?.text ?? "")
    .toContain("![Cut from page 1](/papers/p1/notebook/pictures/0000000000000001.png)");
  // Typing straight after goes below the picture, not over it.
  await page.keyboard.type("The model");
  await expect(notes.locator("p", { hasText: "The model" })).toBeVisible();
  await expect(cut).toBeVisible();

  await notes.locator("p").first().click();
  await notes.evaluate(async (editor) => {
    const png = await (
      await fetch("http://localhost:8000/papers/p1/notebook/pictures/x.png")
    ).blob();
    const data = new DataTransfer();
    data.items.add(new File([png], "shot.png", { type: "image/png" }));
    editor.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true }));
  });
  await expect(notes.locator("img")).toHaveCount(2);
  expect(api.pictures).toBe(2);

  await page.evaluate(() => {
    window.print = () => {
      const shots = [...document.querySelectorAll(".print-root img")] as HTMLImageElement[];
      Object.assign(window, { printed: shots.map((i) => i.complete && i.naturalWidth > 0) });
    };
  });
  await page.getByRole("button", { name: "Download the notes" }).click();
  await page.getByRole("button", { name: "Notes as PDF…" }).click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { printed?: boolean[] }).printed))
    .toEqual([true, true]);
});

test("typing @ links a topic on the map, which shows a badge back to the notes", async ({
  page,
}) => {
  const api = await fakeApi(page, [paper({ graph_version: 2 })]);
  await page.goto("/p/p1");
  await expect(page.locator(".mark-map").first()).toBeVisible();
  await expect(page.getByTestId("note-badge")).toHaveCount(0);
  await openWindow(page, "Notes");
  const notes = page.getByRole("textbox", { name: "Notes on the paper" });
  await notes.click();
  await page.keyboard.type("Opening thoughts.");
  await page.keyboard.press("Enter");
  await page.keyboard.type("See @");
  const menu = page.getByRole("listbox", { name: "Topics on the map" });
  await expect(menu).toBeVisible();
  await page.keyboard.type("transf");
  await expect(menu.getByRole("option").first()).toHaveText("Method: the Transformer");
  await page.keyboard.press("Enter");
  await page.keyboard.type("for the method.");
  const link = notes.getByRole("button", { name: "@Method: the Transformer" });
  await expect(link).toBeVisible();
  await expect
    .poll(() => api.notebooks.p1?.text)
    .toBe("Opening thoughts.\n\nSee @Method: the Transformer for the method.");

  await link.click();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const w = window as unknown as import("@/features/map/testHook").HookWindow;
        return w.__paprish?.store.getState().selected;
      }),
    )
    .toEqual(["m1"]);

  const badge = page.getByRole("button", { name: "In your notes: Method: the Transformer" });
  await expect(badge).toBeVisible();
  await page.getByRole("button", { name: "Close Notes" }).click();
  await expect(notes).toHaveCount(0);
  await badge.click();
  await expect(notes.locator("p").nth(1)).toHaveClass(/cite-focus/);

  await notes.focus();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" @zzz");
  const none = page.getByText("No topic on the map matches.");
  await expect(none).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(none).toHaveCount(0);
});
