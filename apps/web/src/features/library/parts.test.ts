import { expect, test } from "vitest";
import type { PaperRecord } from "@/types/library";
import { workPercent } from "./parts";

const at = (status: PaperRecord["status"], percent: number) =>
  ({ status, progress: { stage: status, percent, message: "" } }) as unknown as PaperRecord;

test("a map counts from the start of its own stage, not the whole job's", () => {
  expect(workPercent(at("parsing", 20))).toBe(20);
  expect(workPercent(at("extracting", 32))).toBe(0);
  expect(workPercent(at("extracting", 66))).toBe(50);
  expect(workPercent(at("verifying", 100))).toBe(100);
});
