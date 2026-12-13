import { describe, expect, it } from "vitest";
import { abbreviations, speakable, words } from "@/lib/speakable";

describe("words", () => {
  it.each([
    [
      "\\frac{QK^\\top}{\\sqrt{d_k}}",
      "the fraction Q K transpose, over the square root of d sub k,",
    ],
    ["\\frac{a}{b}", "a over b"],
    ["x^2 + y^{-1}", "x squared plus y inverse"],
    ["\\alpha \\leq 0.5", "alpha is at most 0.5"],
    ["\\mathbb{E}[\\ell]", "the expected value of"],
    ["\\text{softmax}(z)_i", "softmax z sub i"],
    ["e^{t}", "e to the power t"],
    ["-x", "negative x"],
    ["\\hat{y} \\approx y", "y hat is about y"],
  ])("%s", (tex, said) => expect(words(tex)).toBe(said));
});

describe("speakable", () => {
  it("drops citation marks and markup, and reads math in words", () => {
    expect(
      speakable(
        "Attention scores are $\\frac{a}{b}$ [s0012][s0013], **not** `raw` logits [s0014].",
      ),
    ).toBe("Attention scores are a over b, not raw logits.");
  });

  it("gives each list item and paragraph its own sentence", () => {
    expect(
      speakable("Two costs:\n\n- memory [s0002]\n- time\n\nBeyond the paper: heaps are old"),
    ).toBe("Two costs: memory. time. Beyond the paper: heaps are old.");
  });

  it("says links, symbols and abbreviations as words", () => {
    expect(
      speakable(
        "See [the code](https://github.com/x/y) or https://x.org, e.g. a 46.9% gain, ~2× faster (Fig. 3, Smith et al.).",
      ),
    ).toBe(
      "See the code or a link, for example, a 46.9 percent gain, about 2 times faster (figure 3, Smith and colleagues).",
    );
  });

  it("sets a displayed equation apart", () => {
    expect(speakable("The loss is\n$$L = -\\log p$$\nfor each token.")).toBe(
      "The loss is. L equals negative log p. for each token.",
    );
  });

  it("drops a paper's numbered citations", () => {
    expect(speakable("Sorting was studied before [1] at length [3, 4], and since [5–7].")).toBe(
      "Sorting was studied before at length, and since.",
    );
  });

  it("says big-O costs and superscripts", () => {
    expect(speakable("Self-attention costs O(n² · d) per layer.")).toBe(
      "Self-attention costs order n squared times d per layer.",
    );
  });

  it("spells out short forms Kokoro would say as words", () => {
    expect(speakable("Data from IoT devices, with QoS and QoE.")).toBe(
      "Data from I-O-T devices, with Q-O-S and Q-O-E.",
    );
    const own = abbreviations([
      { term: "Mobile edge computing", forms: ["mobile edge computing", "mec"] },
      { term: "Generative adversarial network", forms: ["gan"] },
      { term: "Service level agreement", forms: ["sla"] },
    ]);
    expect(speakable("MEC servers and two MECs run a GAN under the SLA.", own)).toBe(
      "M-E-C servers and two M-E-Cs run a GAN under the S-L-A.",
    );
    expect(speakable("AND THE MEC", own)).toBe("AND THE M-E-C.");
    expect(speakable("MEC stays a word without the glossary.")).toBe(
      "MEC stays a word without the glossary.",
    );
  });
});
