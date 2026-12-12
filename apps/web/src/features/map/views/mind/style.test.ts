import { expect, it } from "vitest";
import { measureNode } from "./style";

it("draws canvas labels with their math written out", () => {
  expect(measureNode("Scale by $1/\\sqrt{d_k}$", "main").lines.join(" ")).toBe("Scale by 1/√(dₖ)");
});
