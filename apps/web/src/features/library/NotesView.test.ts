import { expect, test } from "vitest";
import { ago, recency, tagsIn } from "./NotesView";

test("tags start a word; headings and anchors in links are not tags", () => {
  expect(tagsIn("# Heading\nRead #Later, and (#rl-basics) again; issue#4 no")).toEqual([
    "later",
    "rl-basics",
  ]);
  expect(tagsIn(null)).toEqual([]);
});

test("notes are grouped by how recently they changed", () => {
  const now = new Date(2026, 11, 15, 12);
  expect(recency(new Date(2026, 11, 15, 9).toISOString(), now)).toBe("Today");
  expect(recency(new Date(2026, 11, 14, 9).toISOString(), now)).toBe("Yesterday");
  expect(recency(new Date(2026, 11, 10, 9).toISOString(), now)).toBe("This week");
  expect(recency(new Date(2026, 11, 2, 9).toISOString(), now)).toBe("This month");
  expect(recency(new Date(2026, 10, 2, 9).toISOString(), now)).toMatch(/November/);
  expect(recency(new Date(2025, 10, 2, 9).toISOString(), now)).toMatch(/2025/);
  expect(recency("", now)).toBe("Earlier");
});

test("edits read as relative times", () => {
  const now = Date.UTC(2026, 11, 15, 12);
  expect(ago(new Date(now - 30_000).toISOString(), now)).toBe("just now");
  expect(ago(new Date(now - 2 * 3_600_000).toISOString(), now)).toBe("2 hours ago");
  expect(ago(new Date(now - 86_400_000).toISOString(), now)).toBe("yesterday");
});
