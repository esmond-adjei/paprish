import { expect, it } from "vitest";
import { canMove, followed } from "./folderPaths";

it("a folder moves anywhere but where it is, itself, and its own subfolders", () => {
  expect(canMove("A / B", "")).toBe(true);
  expect(canMove("A / B", "C")).toBe(true);
  expect(canMove("A", "AB")).toBe(true);
  expect(canMove("A / B", "A")).toBe(false);
  expect(canMove("A", "A")).toBe(false);
  expect(canMove("A", "A / B")).toBe(false);
  expect(canMove("A", "")).toBe(false);
});

it("paths inside a moved folder follow it", () => {
  expect(followed("A / B / C", "A / B", "B")).toBe("B / C");
  expect(followed("AB", "A", "C / A")).toBe("AB");
});
