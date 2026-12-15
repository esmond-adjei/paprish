import { describe, expect, it } from "vitest";
import { DEFAULT_LOOK, PRESETS, parseLook, previewAttrs, surprise } from "./look";

describe("parseLook", () => {
  it("keeps known choices and drops the rest", () => {
    expect(parseLook('{"font":"serif","accent":"lime","corners":3}')).toEqual({
      ...DEFAULT_LOOK,
      font: "serif",
    });
    expect(parseLook("not json")).toEqual(DEFAULT_LOOK);
    expect(parseLook(null)).toEqual(DEFAULT_LOOK);
  });
});

describe("surprise", () => {
  it("always changes the look but keeps the motion setting", () => {
    let n = 0;
    const steps = [0, 0, 0, 0, 0.99, 0.5, 0.5, 0.5];
    const look = surprise(DEFAULT_LOOK, () => steps[n++ % steps.length] as number);
    expect(look).not.toEqual(DEFAULT_LOOK);
    expect(surprise({ ...DEFAULT_LOOK, motion: "calm" }).motion).toBe("calm");
  });
});

describe("presets", () => {
  it("are all different and name every attribute in a preview", () => {
    expect(new Set(PRESETS.map((p) => JSON.stringify(p.look))).size).toBe(PRESETS.length);
    expect(previewAttrs(DEFAULT_LOOK)).toEqual({
      "data-corners": "soft",
      "data-font": "inter",
      "data-accent": "cobalt",
      "data-tint": "neutral",
      "data-motion": "full",
    });
  });
});
