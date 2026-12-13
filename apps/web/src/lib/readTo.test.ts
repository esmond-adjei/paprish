import { beforeEach, describe, expect, it } from "vitest";
import { noteRead, readTo } from "./readTo";

const store = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
  },
});

describe("how far a paper has been read", () => {
  beforeEach(() => store.clear());

  it("keeps the furthest page, not the latest", () => {
    noteRead("p", 8, 61);
    noteRead("p", 3, 61);
    expect(readTo("p")).toEqual({ page: 8, of: 61 });
    noteRead("p", 12, 61);
    expect(readTo("p")).toEqual({ page: 12, of: 61 });
  });

  it("falls back to the scroll place of a paper read before", () => {
    localStorage.setItem("paprish.place.q", "0.115");
    expect(readTo("q", 61)).toEqual({ page: 8, of: 61 });
    expect(readTo("q")).toBeNull();
    expect(readTo("never", 10)).toBeNull();
  });
});
