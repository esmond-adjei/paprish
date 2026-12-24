import type { JSONContent } from "@tiptap/react";
import { API } from "@/lib/api";

/** Whether showing a picture stays on this computer. A model can be tricked into naming a web address that carries the paper's text away. */
export const isLocalPicture = (src: unknown): src is string =>
  typeof src === "string" &&
  ["/papers/", `${API}/papers/`, "data:", "blob:"].some((start) => src.startsWith(start));

/** A model's words as note blocks, each picture from the web replaced by its description. */
export function withoutWebPictures(nodes: JSONContent[], inline = false): JSONContent[] {
  return nodes.flatMap((node) => {
    if (node.type === "image" && !isLocalPicture(node.attrs?.src)) {
      const alt = node.attrs?.alt;
      if (!alt) return [];
      const text = { type: "text", text: String(alt) };
      return [inline ? text : { type: "paragraph", content: [text] }];
    }
    if (!node.content) return [node];
    const holdsText = node.type === "paragraph" || node.type === "heading";
    const content = withoutWebPictures(node.content, holdsText);
    // The editor refuses a quote or list item with nothing in it.
    return content.length || holdsText ? [{ ...node, content }] : [];
  });
}
