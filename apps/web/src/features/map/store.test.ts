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

describe("closing topics", () => {
  const nested = () => {
    const map = createMapStore();
    map.setState({
      parents: new Map([
        ["branch", "root"],
        ["group", "branch"],
        ["point", "group"],
      ]),
      selected: ["point", "group"],
    });
    return map.getState;
  };

  it("moves a selection inside a closed topic up to it", () => {
    const map = nested();
    map().toggleCollapsed("group");
    expect(map().selected).toEqual(["group"]);
    map().resetCollapsed(new Set(["branch", "group"]));
    expect(map().selected).toEqual(["branch"]);
  });

  it("leaves a selection outside it alone", () => {
    const map = nested();
    map().toggleCollapsed("other");
    expect(map().selected).toEqual(["point", "group"]);
  });
});
