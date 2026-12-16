import { inPageOrder } from "@/lib/notesMarkdown";
import type { Annotation } from "@/types/library";

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className = "") {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  if (className) el.className = className;
  return el;
}

/** The longest the print dialog waits for the notebook's pictures to arrive. */
const PICTURES_MS = 5000;

/** Opens the print dialog on the paper's highlights and a copy of the notebook as drawn, for saving as PDF. */
export async function printNotes(
  title: string,
  link: string,
  annotations: Annotation[],
  notebook: Element,
) {
  for (const old of document.querySelectorAll(".print-root")) old.remove();
  const root = element("article", undefined, "print-root md");
  root.append(element("h1", title));
  const back = element("a", "Open in Paprish");
  back.href = link;
  const line = element("p");
  line.append(back);
  root.append(line);

  const marks = inPageOrder(annotations);
  if (marks.length) {
    root.append(element("h2", "Highlights"));
    for (const a of marks) {
      const quote = element(
        "blockquote",
        a.quote ? `${a.quote} (page ${a.page})` : `Page ${a.page}`,
      );
      root.append(quote);
      if (a.comment) root.append(element("p", a.comment));
    }
  }
  const copy = notebook.cloneNode(true) as Element;
  copy.removeAttribute("contenteditable");
  for (const el of copy.querySelectorAll("[contenteditable]"))
    el.removeAttribute("contenteditable");
  if (copy.textContent?.trim() || copy.querySelector("img")) {
    root.append(element("h2", "Notes"));
    root.append(...copy.childNodes);
  }

  const before = document.title;
  // The browser names the saved PDF after the page title.
  document.title = `${title} - notes`;
  document.body.append(root);
  document.documentElement.classList.add("printing");
  const done = () => {
    root.remove();
    document.documentElement.classList.remove("printing");
    document.title = before;
    window.removeEventListener("afterprint", done);
  };
  window.addEventListener("afterprint", done);
  // A copied picture starts loading only once it is in the page; printing sooner leaves a blank.
  const pictures = [...root.querySelectorAll("img")].map((img) => {
    img.loading = "eager";
    return img.decode().catch(() => {});
  });
  await Promise.race([Promise.all(pictures), new Promise((wait) => setTimeout(wait, PICTURES_MS))]);
  window.print();
}
