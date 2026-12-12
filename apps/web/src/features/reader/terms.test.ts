import { expect, test } from "vitest";
import { firstUses } from "@/features/reader/terms";
import type { Term } from "@/types/library";

const term = (...forms: [string, ...string[]]): Term => ({ term: forms[0], forms, meaning: "m" });
const found = (text: string, terms: Term[], skip?: Parameters<typeof firstUses>[2]) =>
  firstUses(text, terms, skip).map((h) => [h.term, text.slice(h.start, h.end)]);

test("only the first use is marked, in any listed spelling, plurals included", () => {
  expect(
    found("Language models and LMs. A language model.", [term("language model", "LM")]),
  ).toEqual([[0, "Language models"]]);
});

test("the longer term wins, and parts of words are left alone", () => {
  expect(
    found("CNN Softmax, resoftmaxed, then Softmax", [term("Softmax"), term("CNN Softmax")]),
  ).toEqual([
    [1, "CNN Softmax"],
    [0, "Softmax"],
  ]);
});

test("abbreviations match by exact case", () => {
  expect(found("it is a bet, but BET and IS differ", [term("BET"), term("IS")])).toEqual([
    [0, "BET"],
    [1, "IS"],
  ]);
});

test("spaces and dashes may differ, and odd characters are literal", () => {
  expect(
    found("receding‐horizon  control of |V |", [term("receding-horizon control"), term("|V |")]),
  ).toEqual([
    [0, "receding‐horizon  control"],
    [1, "|V |"],
  ]);
});

test("a skipped place leaves the next use to be marked", () => {
  const hits = firstUses("dropout then dropout", [term("dropout")], (h) => h.start === 0);
  expect(hits).toEqual([{ term: 0, start: 13, end: 20 }]);
});
