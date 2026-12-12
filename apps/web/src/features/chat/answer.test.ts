import { describe, expect, it } from "vitest";
import { blocksOf, noteText, sourcesOf } from "@/features/chat/answer";
import { parseEvents } from "@/lib/api";
import type { DocModel } from "@/types/docmodel";

const doc = {
  sentences: [
    { id: "s0001", text: "Heaps sort fast.", page: 2, bboxes: [] },
    { id: "s0002", text: "It needs memory.", page: 3, bboxes: [] },
  ],
} as unknown as DocModel;

describe("answers", () => {
  it("numbers cited sentences in order and drops ids the paper does not have", () => {
    const text = "Fast [s0002] and [s0001], again [s0002]. Not [s9999].";
    const blocks = blocksOf(text, sourcesOf(text, undefined, doc));
    const cites = (blocks[0]?.items[0] ?? []).flatMap((p) =>
      typeof p === "string" ? [] : [p.cite],
    );
    expect(cites).toEqual([1, 2, 1]);
    expect(blocks[0]?.items[0]?.filter((p) => typeof p === "string").join("")).toBe(
      "Fast  and , again . Not .",
    );
  });

  it("keeps lists and the background paragraph apart", () => {
    const text =
      "Two costs:\n\n- memory [s0002]\n- time\n\nBeyond the paper: heaps are old [s0001].";
    const blocks = blocksOf(text, sourcesOf(text, undefined, doc));
    expect(blocks[2]?.items[0]?.every((p) => typeof p === "string")).toBe(true);
    expect(blocks.map((b) => [b.list, b.beyond, b.items.length])).toEqual([
      [false, false, 1],
      [true, false, 2],
      [false, true, 1],
    ]);
  });

  it("writes a note with page numbers in place of markers", () => {
    const text = "It is **fast** [s0001].";
    expect(noteText(text, sourcesOf(text, undefined, doc))).toBe("It is fast (p. 2).");
  });
});

describe("event stream", () => {
  it("reads whole records and keeps a partial one for later", () => {
    const seen: unknown[] = [];
    const rest = parseEvents('data: {"a":1}\n\ndata: {"b"', (e) => seen.push(e));
    expect(seen).toEqual([{ a: 1 }]);
    expect(parseEvents(`${rest}:2}\n\n`, (e) => seen.push(e))).toBe("");
    expect(seen).toEqual([{ a: 1 }, { b: 2 }]);
  });
});
