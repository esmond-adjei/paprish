import { expect, it } from "vitest";
import { isLocalPicture, withoutWebPictures } from "./pictures";

it("knows the pictures that need nothing from the web", () => {
  const local = ["/papers/p1/a.png", "http://localhost:8000/papers/p1/a.png", "data:image/png,x"];
  expect(local.every(isLocalPicture)).toBe(true);
  const web = ["https://evil.test/x.png", "//evil.test/x.png", "http://localhost:8000.evil.test/"];
  expect(web.some(isLocalPicture)).toBe(false);
});

it("puts a web picture's description in its place, wherever it is", () => {
  const image = (src: string, alt = "") => ({ type: "image", attrs: { src, alt } });
  const text = { type: "text", text: "chart" };
  const kept = image("/papers/p1/a.png");
  expect(
    withoutWebPictures([
      kept,
      image("https://evil.test/x.png", "chart"),
      { type: "paragraph", content: [image("https://evil.test/x.png", "chart")] },
      { type: "blockquote", content: [image("https://evil.test/x.png")] },
    ]),
  ).toEqual([
    kept,
    { type: "paragraph", content: [text] },
    { type: "paragraph", content: [text] },
    { type: "blockquote", content: [] },
  ]);
});
