import { describe, expect, it } from "vitest";
import { buildScene } from "@/features/map/canvas/scene";
import { sceneSvg } from "@/features/map/canvas/svg";
import { indexGraph } from "@/lib/graph";
import { BRANCHES, type Palette } from "@/lib/palette";
import { sample } from "@/testing/fixtures";
import { jsonOf, markdownOf, obsidianOf, zipOf } from "./exports";
import { mind, sizesFor } from "./testing";
import { layoutStack } from "./views/stack";

const index = indexGraph(sample());

describe("markdownOf", () => {
  const md = markdownOf(index);

  it("starts with the title and nests topics under their branch", () => {
    expect(md.startsWith(`# ${index.graph.paper.title}\n`)).toBe(true);
    expect(md).toMatch(/^- \*\*Claims\*\*/m);
    expect(md).toMatch(/^ {2}- \*\*Convolutional models need more steps/m);
  });

  it("gives pages and the links across the map", () => {
    expect(md).toMatch(/_\(Claim, p\. \d+\)_/);
    expect(md).toContain("## Links across the map");
  });
});

describe("jsonOf", () => {
  it("round-trips the map", () => {
    expect(JSON.parse(jsonOf(index))).toEqual(index.graph);
  });
});

describe("obsidianOf", () => {
  const files = obsidianOf(index);
  const title = files[0]?.name.split("/")[0] ?? "";

  it("writes one note per topic, references apart", () => {
    const topics = index.graph.nodes.filter((n) => n.id !== index.graph.root_id).length;
    expect(files).toHaveLength(topics + 1);
    expect(files[0]?.name).toBe(`${title}/${title}.md`);
    expect(files.some((f) => f.name.startsWith(`${title}/References/`))).toBe(true);
    expect(new Set(files.map((f) => f.name.toLowerCase())).size).toBe(files.length);
  });

  it("links each note to its paper and parent", () => {
    const note = files.find((f) => f.name.includes("Convolutional models need more steps"));
    expect(note?.data).toContain(`paper: "[[${title}]]"`);
    expect(note?.data).toMatch(/Part of \[\[Claims\]\]/);
    expect(note?.data).toMatch(/> — p\. \d+/);
  });
});

describe("zipOf", () => {
  it("keeps accents in names and text", async () => {
    const zip = await zipOf([{ name: "Café/Naïve.md", data: "é" }]);
    const { strFromU8, unzipSync } = await import("fflate");
    const files = unzipSync(new Uint8Array(await zip.arrayBuffer()));
    expect(Object.entries(files).map(([name, b]) => [name, strFromU8(b)])).toEqual([
      ["Café/Naïve.md", "é"],
    ]);
  });
});

describe("sceneSvg", () => {
  const palette = {
    ...Object.fromEntries(
      ["page", "surface", "subtle", "hover", "line", "lineStrong", "icon", "muted", "body"]
        .concat(["emphasis", "ink", "accent", "accentPale", "onAccent", "onBranch"])
        .map((k) => [k, "#123456"]),
    ),
    branch: Object.fromEntries(BRANCHES.map((b) => [b, { line: "#333", fill: "#eee" }])),
  } as unknown as Palette;
  const scene = buildScene({
    index,
    layout: mind(index, new Set()),
    lines: sizesFor(index),
    palette,
    selected: [],
    hovered: null,
  });

  it("draws the depth stack's floors one below the other", () => {
    const { layout, lines } = layoutStack(index, { hideFailed: false });
    const stack = buildScene({ index, layout, lines, palette, selected: [], hovered: null });
    const { svg } = sceneSvg(stack, palette);
    const floors = [...svg.matchAll(/ y="([-\d.]+)" width="[\d.]+" height="([\d.]+)" rx="12"/g)];
    expect(floors).toHaveLength(layout.planes?.length ?? 0);
    const spans = floors.map(([, y, h]) => [Number(y), Number(y) + Number(h)] as const);
    for (const [i, [top]] of spans.entries())
      if (i) expect(top).toBeGreaterThan(spans[i - 1]?.[1] ?? 0);
  });

  it("draws every topic with its text, escaped", () => {
    const { svg, width, height } = sceneSvg(scene, palette);
    expect(svg.startsWith("<svg")).toBe(true);
    expect(width).toBeGreaterThan(100);
    expect(height).toBeGreaterThan(100);
    expect((svg.match(/<text /g) ?? []).length).toBeGreaterThanOrEqual(scene.nodes.length);
    expect(svg).not.toMatch(/NaN|undefined/);
    expect(svg.match(/<text /g)?.length).toBe(svg.match(/<\/text>/g)?.length);
    expect(svg).not.toMatch(/&(?!amp;|lt;|gt;|quot;)/);
  });
});
