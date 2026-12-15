import { expect, it } from "vitest";
import { groupsOf } from "./Proposal";

it("says changes with the same action and place once", () => {
  const change = (paper_id: string, action: "move_to_folder" | "add_tag", value: string) => ({
    paper_id,
    title: paper_id,
    action,
    value,
  });
  const groups = groupsOf([
    change("a", "move_to_folder", "Robotics"),
    change("a", "add_tag", "sim"),
    change("b", "move_to_folder", "Robotics"),
    change("c", "move_to_folder", "Vision"),
  ]);
  expect(groups.map((g) => g.map((c) => c.paper_id))).toEqual([["a", "b"], ["a"], ["c"]]);
});
