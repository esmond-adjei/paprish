import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";

const css = readFileSync(new URL("./globals.css", import.meta.url), "utf8");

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

const block = (opener: string) =>
  new Map(
    [...(css.split(opener)[1]?.split("}")[0] ?? "").matchAll(/--([\w-]+): (#\w{6})/g)].map((m) => [
      m[1] ?? "",
      m[2] ?? "",
    ]),
  );
const light = block('[data-theme="light"] {');
const dark = block('\n[data-theme="dark"] {');

test("every dark palette is the same for the system's dark theme and the chosen one", () => {
  const flat = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, " ");
  const chosen = new Map(
    [...flat.matchAll(/([^{}]*\[data-theme="dark"\][^{}]*)\{ ([^{}]*)\}/g)].flatMap((m) =>
      (m[1] ?? "").split(/,(?![^(]*\))/).map((s) => [s.trim(), m[2]?.trim()] as const),
    ),
  );
  const system = [
    ...flat.matchAll(/@media \(prefers-color-scheme: dark\) \{ ([^{}]*) \{ ([^{}]*)\} \}/g),
  ];
  expect(system).toHaveLength(css.split("@media (prefers-color-scheme: dark)").length - 1);
  expect(system.length).toBeGreaterThanOrEqual(11);
  for (const [, selector = "", rules] of system) {
    const twin = selector.startsWith(":root:not")
      ? selector.replace(':root:not([data-theme="light"])', '[data-theme="dark"]')
      : selector.replace(':not([data-theme="light"])', '[data-theme="dark"]');
    expect(rules?.trim(), selector).toBe(chosen.get(twin));
  }
});

// Set by pdf.js and next/font.
const OUTSIDE = ["--total-scale-factor", "--font-inter", "--font-plex-mono", "--font-source-serif"];

test("every CSS variable used is defined", () => {
  const src = new URL("../", import.meta.url);
  const code = readdirSync(src, { recursive: true, encoding: "utf8" })
    .filter((f) => /\.(css|tsx?)$/.test(f) && !f.includes(".test."))
    .map((f) => readFileSync(new URL(f, src), "utf8"))
    .join("\n");
  const defined = new Set([...code.matchAll(/(--[\w-]+)["'\]]*\s*:/g)].map((m) => m[1] ?? ""));
  for (const m of code.matchAll(/setProperty\("(--[\w-]+)"/g)) defined.add(m[1] ?? "");
  // Names ending in a dash are completed in code, as in `--hl-${colour}`.
  const known = (name: string) =>
    OUTSIDE.includes(name) ||
    defined.has(name) ||
    (name.endsWith("-") && [...defined].some((d) => d.startsWith(name)));
  const used = new Set([...code.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1] ?? ""));
  expect([...used].filter((name) => !known(name))).toEqual([]);
});

const BACKGROUNDS = ["g1", "g2", "g3", "g4", "accent-pale"];

test.each([
  ["light", light],
  ["dark", dark],
])("%s tokens meet WCAG AA contrast", (_, t) => {
  const c = (a: string, b: string) => contrast(t.get(a) ?? "", t.get(b) ?? "");
  for (const bg of BACKGROUNDS) {
    for (const text of ["g8", "g9", "g10", "g11"]) {
      expect(c(text, bg), `${text} text on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  }
  for (const bg of ["g1", "g2", "g3"]) {
    expect(c("accent", bg), `link on ${bg}`).toBeGreaterThanOrEqual(4.5);
    expect(c("g7", bg), `icons and control edges on ${bg}`).toBeGreaterThanOrEqual(3);
  }
  expect(c("on-accent", "accent"), "label on a primary button").toBeGreaterThanOrEqual(4.5);
  expect(c("on-accent", "accent-hover"), "label on a hovered primary").toBeGreaterThanOrEqual(4.5);
  for (const tone of ["danger", "success", "warning"]) {
    for (const bg of ["g1", "g2", `${tone}-pale`]) {
      expect(c(tone, bg), `${tone} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  }
});

const mix = (a: string, b: string, share: number) =>
  `#${[1, 3, 5]
    .map((i) => {
      const x = Number.parseInt(a.slice(i, i + 2), 16);
      const y = Number.parseInt(b.slice(i, i + 2), 16);
      return Math.round(x * share + y * (1 - share))
        .toString(16)
        .padStart(2, "0");
    })
    .join("")}`;

test.each([
  ["light", light, '[data-theme="light"] {'],
  ["dark", dark, '\n[data-theme="dark"] {'],
])("%s paper-type icons stand out 3:1 from every row background", (_, t, opener) => {
  const share = Number(css.split(opener)[1]?.match(/--kind-mix: (\d+)%/)?.[1]) / 100;
  expect(share).toBeGreaterThan(0);
  for (const branch of [
    "claim",
    "question",
    "method",
    "definition",
    "result",
    "limitation",
    "other",
  ]) {
    const icon = mix(t.get(`b-${branch}-line`) ?? "", t.get(`b-${branch}-fill`) ?? "", share);
    for (const bg of BACKGROUNDS)
      expect(contrast(icon, t.get(bg) ?? ""), `${branch} on ${bg}`).toBeGreaterThanOrEqual(3);
  }
});

test("the light on a passage follows the page's colour, not the app's theme", () => {
  for (const accent of ["teal", "rose", "amber", "violet", "graphite"]) {
    const glow = block(`:root[data-accent="${accent}"] {`);
    const own = block(`:is(:root, [data-look])[data-accent="${accent}"] {`);
    const onDark = block(`[data-theme="dark"] [data-look][data-accent="${accent}"] {`);
    expect(glow.get("glow-light"), accent).toBe(own.get("accent"));
    expect(glow.get("glow-dark"), accent).toBe(onDark.get("accent"));
    expect(contrast(glow.get("glow-light") ?? "", "#ffffff"), accent).toBeGreaterThanOrEqual(3);
    expect(contrast(glow.get("glow-dark") ?? "", "#1c1c1c"), accent).toBeGreaterThanOrEqual(3);
  }
  for (const mark of [".mark-focus", ".mark-spoken"]) {
    const rule = css.split(`\n${mark} {`)[1]?.split("}")[0];
    expect(rule).toContain("var(--glow)");
    expect(rule).not.toContain("var(--accent)");
  }
});

test("a highlight in focus is underlined, never boxed", () => {
  for (const mark of [".mark-own", ".mark-active", ".mark-focus", ".mark-spoken", ".cite-focus"]) {
    const rule = css.split(`\n${mark} {`)[1]?.split("}")[0];
    expect(rule, mark).toMatch(/box-shadow: inset 0 -\dpx/);
    expect(rule, mark).not.toMatch(/outline|border/);
  }
});
