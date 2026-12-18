import { describe, expect, it } from "vitest";
import { createMapStore } from "./store";

describe("turning the 3D map", () => {
  it("stops when the map goes flat", () => {
    const map = createMapStore();
    map.getState().setThreeD(true);
    map.getState().setSpin(true);
    expect(map.getState().spin).toBe(true);
    map.getState().setThreeD(false);
    expect(map.getState().spin).toBe(false);
  });
});
