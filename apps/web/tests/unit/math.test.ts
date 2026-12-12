import { describe, expect, it } from "vitest";
import { plainMath, splitMath, texToUnicode } from "@/lib/math";
import { measureNode } from "@/views/mind/style";

describe("math in model text", () => {
  it("finds inline and display math in every common delimiter", () => {
    expect(splitMath("Loss $L = -\\log p$ falls.")).toEqual([
      { math: false, text: "Loss " },
      { math: true, tex: "L = -\\log p", display: false },
      { math: false, text: " falls." },
    ]);
    expect(splitMath("$$a^2$$ and \\[b\\] and \\(c\\)").filter((p) => p.math)).toEqual([
      { math: true, tex: "a^2", display: true },
      { math: true, tex: "b", display: true },
      { math: true, tex: "c", display: false },
    ]);
  });

  it("leaves prices and lone dollar signs as prose", () => {
    expect(splitMath("It cost $5 and $10 to train.")).toEqual([
      { math: false, text: "It cost $5 and $10 to train." },
    ]);
    expect(splitMath("Budget: $300.")).toHaveLength(1);
  });

  it("writes LaTeX out in Unicode for the canvas", () => {
    expect(texToUnicode("\\sqrt{d_k}")).toBe("√(dₖ)");
    expect(texToUnicode("\\frac{QK^T}{\\sqrt{d_k}}")).toBe("(QKᵀ)/(√(dₖ))");
    expect(texToUnicode("O(n^2 \\cdot d)")).toBe("O(n² · d)");
    expect(texToUnicode("\\alpha \\le 0.1")).toBe("α ≤ 0.1");
    expect(texToUnicode("\\mathbf{x}_{t+1}")).toBe("xₜ₊₁");
    expect(texToUnicode("e^{-\\lambda t}")).toBe("e^(-λt)");
    expect(plainMath("Scales by $1/\\sqrt{d_k}$ to keep gradients")).toBe(
      "Scales by 1/√(dₖ) to keep gradients",
    );
    expect(plainMath("No math here")).toBe("No math here");
  });

  it("draws canvas labels with their math written out", () => {
    expect(measureNode("Scale by $1/\\sqrt{d_k}$", "main").lines.join(" ")).toBe(
      "Scale by 1/√(dₖ)",
    );
  });
});
