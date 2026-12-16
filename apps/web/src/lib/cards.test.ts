import { describe, expect, test } from "vitest";
import { indexGraph } from "@/lib/graph";
import type { Card, CardMemory } from "@/types/library";
import type { PaperGraph } from "@/types/papergraph";
import {
  around,
  askable,
  grouped,
  judged,
  marginAsks,
  matches,
  nextDue,
  numbered,
  placed,
  strength,
  topicMemory,
  topicOf,
  unnumbered,
} from "./cards";

const DAY = "2026-12-16";
const memory = (over: Partial<CardMemory> = {}): CardMemory => ({
  box: 2,
  due: "2026-12-19",
  last: DAY,
  sure: "think",
  correct: true,
  ...over,
});
const card = (over: Partial<Card> = {}): Card => ({
  id: "c",
  kind: "redacted",
  prompt: "?",
  answer: "faster",
  paper: { id: "p", title: "P" },
  by: "model",
  ...over,
});

describe("a typed answer", () => {
  test.each([
    ["micro profiling", "Micro-profiling", true],
    ["the thief scheduler", "Thief Scheduler", true],
    ["edge server", "edge servers", true],
    ["continous learning", "Continuous learning", true],
    ["29", "29%", true],
    ["29 %", "29%", true],
    ["40000", "40,000 items", true],
    ["200x", "200×", true],
    ["28%", "29%", false],
    ["2.5 seconds", "25 seconds", false],
    ["slower", "faster", false],
    ["loss", "lose", false],
    ["training", "inference", false],
    ["  ", "faster", false],
  ])("%s for %s", (typed, answer, right) => expect(matches(typed, [answer])).toBe(right));

  test("may be any of the forms", () =>
    expect(matches("LSTM", ["long short-term memory", "LSTM"])).toBe(true));
});

test("ink covers the whole word it hides, not part of another", () =>
  expect(around("A setting for a set of 4.", "set")).toEqual(["A setting for a ", " of 4."]));

test("cards are asked when new or due", () => {
  expect(askable(card(), DAY)).toBe(true);
  expect(askable(card({ memory: memory() }), DAY)).toBe(false);
  expect(askable(card({ memory: memory({ due: DAY }) }), DAY)).toBe(true);
  expect(nextDue([card({ memory: memory() }), card()], DAY)).toBe(3);
  expect(nextDue([card()], DAY)).toBeNull();
});

test("memory fades to half by the day a card is due", () => {
  expect(strength(null, DAY)).toBe(0);
  expect(strength(memory({ correct: false }), DAY)).toBe(0);
  expect(strength(memory(), DAY)).toBe(1);
  expect(strength(memory(), "2026-12-19")).toBe(0.5);
  expect(strength(memory({ box: 5 }), "2026-12-19")).toBeGreaterThan(0.9);
});

const node = (id: string, sentences: string[], type = "claim") => ({
  id,
  type,
  label: id,
  importance: 0.5,
  spans: sentences.length ? [{ quote: "", page: 1, sentence_ids: sentences }] : [],
});
const edge = (source: string, target: string) => ({
  id: `${source}-${target}`,
  source,
  target,
  type: "contains",
});
const index = indexGraph({
  root_id: "root",
  nodes: [
    node("root", ["s1"]),
    node("a", ["s1", "s2"]),
    node("a1", ["s2"]),
    node("a2", ["s3"]),
    node("b", ["s9"]),
  ],
  edges: [edge("root", "a"), edge("a", "a1"), edge("a", "a2"), edge("root", "b")],
} as unknown as PaperGraph);
const on = (sentence: string, over: Partial<Card> = {}) =>
  card({ spans: [{ quote: "", page: 1, sentence_ids: [sentence] }], ...over });

test("a card belongs to the most specific topic its sentence is in", () => {
  expect(topicOf(on("s2"), index)).toBe("a1");
  expect(topicOf(on("s8"), index)).toBeNull();
  expect(topicOf(card({ kind: "term", answer: "A2" }), index)).toBe("a2");
});

test("a topic is remembered as well as what is inside it, and topics with no cards keep out", () => {
  const { strength, asks } = topicMemory(
    [on("s2", { id: "x", memory: memory() }), on("s2", { id: "y" })],
    index,
    DAY,
  );
  expect([...strength]).toEqual([
    ["a1", 0.5],
    ["a", 0.5],
    ["a2", 0.5],
  ]);
  expect([...asks].map(([id, cards]) => [id, cards.map((c) => c.id)])).toEqual([["a1", ["y"]]]);
});

test("margin questions ink out only what they ask for, and none answers itself", () => {
  const spans = [{ quote: "", page: 2, bboxes: [{ page: 2, x0: 0, y0: 0, x1: 9, y1: 9 }] }];
  const asks = marginAsks(
    [
      card({ id: "ink", spans }),
      card({ id: "result", kind: "result", spans }),
      card({ id: "defend", kind: "defend", spans }),
      card({ id: "forgery", kind: "forgery", spans }),
      card({ id: "known", spans, memory: memory() }),
      card({ id: "nowhere" }),
    ],
    DAY,
  );
  expect(asks.map((a) => [a.id, a.ink])).toEqual([
    ["ink", "faster"],
    ["result", "all"],
    ["defend", null],
  ]);
});

test("judgement is spoken of only with enough answers, and the overconfident are told", () => {
  const level = (sure: "guess" | "think" | "certain", asked: number, right: number) => ({
    sure,
    asked,
    right,
  });
  expect(judged([level("certain", 4, 0)])).toBeNull();
  expect(judged([level("certain", 10, 6)])).toContain("wrong 40% of the time");
  expect(judged([level("certain", 10, 9), level("guess", 10, 8)])).toContain("mostly right");
  expect(judged([level("certain", 10, 9)])).toContain("usually right");
});

describe("the list of questions", () => {
  const deck = {
    written: true,
    cards: [
      card({ id: "due", memory: memory({ due: DAY }) }),
      card({ id: "new", kind: "term", prompt: "Sorting in place" }),
      card({ id: "later", memory: memory() }),
    ],
    archived: [card({ id: "old", archived: true })],
  };
  const ids = (search?: string) =>
    grouped(deck, DAY, search).map((g) => [g.name, ...g.cards.map((c) => c.id)]);

  test("is in groups by when each is asked, and can be searched", () => {
    expect(ids()).toEqual([
      ["Due", "due"],
      ["New", "new"],
      ["Not due yet", "later"],
      ["Archived", "old"],
    ]);
    expect(ids("place name")).toEqual([["New", "new"]]);
  });

  test("moves a card between its parts and keeps its place", () => {
    const away = placed(deck, card({ id: "new", archived: true }));
    expect(away.cards.map((c) => c.id)).toEqual(["due", "later"]);
    expect(away.archived?.map((c) => c.id)).toEqual(["old", "new"]);
    const same = placed(deck, card({ id: "new", prompt: "Changed" }));
    expect(same.cards.map((c) => c.prompt)).toEqual(["?", "Changed", "?"]);
  });
});

test("an explanation is edited with source numbers and saved with sentence ids", () => {
  const cites = ["s0040", "s0041"].map((id) => ({ quote: "q", page: 1, sentence_ids: [id] }));
  const why = "It grows [s0041] in 2020 [s0040, s0041].";
  expect(numbered(why, cites)).toBe("It grows [2] in 2020 [1, 2].");
  expect(unnumbered(numbered(why, cites), cites)).toBe(why);
});
