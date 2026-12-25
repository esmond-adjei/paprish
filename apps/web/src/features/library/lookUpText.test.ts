import { expect, it } from "vitest";
import { gave, lookUpOf, stopsOf } from "./lookUpText";

const step = (label: string, result = "") => ({ label, result });

it("knows each look-up from its saved sentence", () => {
  const read = (label: string) => {
    const { kind, subject } = lookUpOf(step(label));
    return [kind, subject];
  };
  expect(read("Listed the papers")).toEqual(["library", ""]);
  expect(read("Listed the papers in AI / RL")).toEqual(["library", "in AI / RL"]);
  expect(read('Searched the papers for "edge "cases""')).toEqual(["passages", 'edge "cases"']);
  expect(read('Searched arXiv and OpenAlex for "sim"')).toEqual(["web", "sim"]);
  expect(read('Read the map of "MuJoCo Playground"')).toEqual(["read", "MuJoCo Playground"]);
  expect(read('Read 3 sentences of "Isaac Gym"')).toEqual(["read", "Isaac Gym"]);
  expect(read("Proposed 1 change to the library")).toEqual([
    "other",
    "Proposed 1 change to the library",
  ]);
});

it("gathers look-ups of one kind into a stop, in order", () => {
  const stops = stopsOf([
    step("Listed the papers"),
    step('Read the map of "A"', "No map yet"),
    step('Read 2 sentences of "B"', "6 sentences"),
    step('Searched the papers for "x"'),
    step('Read the map of "C"', "14 points"),
  ]);
  expect(stops.map((s) => `${s[0]?.kind} ${s.length}`)).toEqual([
    "library 1",
    "read 2",
    "passages 1",
    "read 1",
  ]);
  expect(stops[1]?.map(gave)).toEqual([false, true]);
});
