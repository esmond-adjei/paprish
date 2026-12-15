import { describe, expect, it } from "vitest";
import { topicMentions } from "./notebooks";

const link = (id: string) => ({ type: "topicLink", attrs: { id, label: id } });
const para = (...content: object[]) => ({ type: "paragraph", content });

describe("topicMentions", () => {
  it("lists each linked topic with the top-level blocks that link it, once each", () => {
    const doc = {
      type: "doc",
      content: [
        para(link("a"), { type: "text", text: " and " }, link("a")),
        para({ type: "text", text: "nothing" }),
        {
          type: "bulletList",
          content: [{ type: "listItem", content: [para(link("b"), link("a"))] }],
        },
      ],
    };
    expect([...topicMentions(doc)]).toEqual([
      ["a", [0, 2]],
      ["b", [2]],
    ]);
  });

  it("finds nothing in no notebook", () => {
    expect(topicMentions(null).size).toBe(0);
  });
});
