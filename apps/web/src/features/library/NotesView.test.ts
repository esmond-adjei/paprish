import { expect, test } from "vitest";
import { tagsIn } from "./NotesView";

test("tags start a word; headings and anchors in links are not tags", () => {
  expect(tagsIn("# Heading\nRead #Later, and (#rl-basics) again; issue#4 no")).toEqual([
    "later",
    "rl-basics",
  ]);
  expect(tagsIn(null)).toEqual([]);
});
