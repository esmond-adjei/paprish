import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const css = readFileSync(new URL("../../src/app/globals.css", import.meta.url), "utf8");

const lum = (hex: string) => {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi = 0, lo = 0] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const colours = (selector: string) => {
  const block = css.split("/* Highlighter colours")[1]?.split(`${selector} {`)[1]?.split("}")[0];
  return new Map(
    [...(block ?? "").matchAll(/--hl-([\w-]+): (#\w{6})/g)].map((m) => [m[1] ?? "", m[2] ?? ""]),
  );
};

// Page and text as the PDF shows them: untouched, or inverted by the dark filter.
test.each([
  [":root", "#ffffff", "#000000"],
  [".pdf-dark", "#1c1c1c", "#e3e3e3"],
])("%s highlights keep text readable and outlines visible", (selector, page, text) => {
  const all = colours(selector);
  const fills = [...all].filter(([k]) => !k.endsWith("-edge"));
  expect(fills).toHaveLength(14);
  for (const [key, fill] of fills) {
    const edge = all.get(`${key}-edge`) ?? "";
    expect(contrast(fill, text), `${key} text`).toBeGreaterThanOrEqual(4.5);
    expect(contrast(edge, page), `${key} outline on the page`).toBeGreaterThanOrEqual(3);
    expect(contrast(edge, fill), `${key} outline on its fill`).toBeGreaterThanOrEqual(2);
  }
});
