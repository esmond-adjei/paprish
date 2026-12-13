import { expect, test } from "vitest";
import { tokens } from "./format";

test("token counts read the way providers quote them", () => {
  expect(tokens(1_000_000)).toBe("1M");
  expect(tokens(1_048_576)).toBe("1M");
  expect(tokens(1_500_000)).toBe("1.5M");
  expect(tokens(262_144)).toBe("262k");
  expect(tokens(8192)).toBe("8k");
});
