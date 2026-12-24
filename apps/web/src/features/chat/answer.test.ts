import { describe, expect, it } from "vitest";
import { figuresOf, noteText, prepare, sourcesOf, whileWriting } from "@/features/chat/answer";
import { parseEvents } from "@/lib/api";
import type { DocModel } from "@/types/docmodel";

const doc = {
  sentences: [
    { id: "s0001", text: "Heaps sort fast.", page: 2, bboxes: [] },
    { id: "s0002", text: "It needs memory.", page: 3, bboxes: [] },
  ],
  figures: [
    {
      id: "fig_0",
      label: "Figure 1",
      kind: "figure",
      caption: "Time against input size.",
      page: 2,
      bboxes: [],
    },
  ],
} as unknown as DocModel;

describe("answers", () => {
  it("numbers cited sentences in order and drops ids the paper does not have", () => {
    const text = "Fast [s0002] and [s0001], again [s0002]. Not [s9999].";
    expect(prepare(text, sourcesOf(text, undefined, doc)).main).toBe(
      "Fast [1](#cite-s0002) and [2](#cite-s0001), again [1](#cite-s0002). Not.",
    );
  });

  it("keeps the background paragraph apart, without its marks, and code as written", () => {
    const text =
      "Two costs:\n\n- [ ] memory [s0002]\n\nBeyond the paper: heaps are old [s0001].\n\n```py\nx = a[s0001]\n```";
    const out = prepare(text, sourcesOf(text, undefined, doc));
    expect(out.main).toBe("Two costs:\n\n- [ ] memory [1](#cite-s0002)\n\n");
    expect(out.beyond).toBe("heaps are old.");
    expect(out.after).toBe("\n\n```py\nx = a[s0001]\n```");
  });

  it("splits grouped marks while the answer is written, and holds back one not finished", () => {
    expect(whileWriting("Fast [s0001, S0002; s0004-s0006].")).toBe(
      "Fast [s0001][s0002][s0004][s0005][s0006].",
    );
    expect(whileWriting("Fast [s0001 \u2013 s0099], [s0001, see below]")).toBe(
      "Fast [s0001][s0099], [s0001, see below]",
    );
    for (const cut of [" [", " [s00", " [s0001, ", " [s0001-s00", " [fig_"])
      expect(whileWriting(`Fast${cut}`)).toBe("Fast");
    expect(whileWriting("```\nx[s0001, s0002]\n```")).toBe("```\nx[s0001, s0002]\n```");
  });

  it("turns LaTeX brackets into dollar signs and leaves prices alone", () => {
    expect(prepare("Loss \\(x^2\\) and \\[y\\]", new Map()).main).toBe("Loss $x^2$ and $$y$$");
    expect(prepare("It cost $5 and $10.", new Map()).main).toBe("It cost \\$5 and \\$10.");
  });

  it("writes a note with page numbers in place of markers", () => {
    const text = "It is **fast** [s0001].";
    expect(noteText(text, sourcesOf(text, undefined, doc))).toBe("It is fast (p. 2).");
  });

  it("shows the figures an answer points to and drops ids the paper does not have", () => {
    const text = "It rises [fig_0], unlike [fig9].\n\nBeyond the paper: old [fig_0].";
    const figures = figuresOf(text, undefined, doc);
    const out = prepare(text, sourcesOf(text, undefined, doc), figures);
    expect(out.main).toBe("It rises [Figure 1](#figure-fig_0), unlike.\n\n");
    expect(out.beyond).toBe("old.");
    expect(noteText("Figure 1 shows it [fig_0].", new Map(), figures)).toBe(
      "Figure 1 shows it (Figure 1, p. 2).",
    );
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
