import { FONTS, type FontId, setMeasure } from "./text";

const FAMILY: Record<FontId, string> = {
  sans: "PaprishSans",
  sansMedium: "PaprishSansMedium",
  mono: "PaprishMono",
  serif: "PaprishSerif",
};

const REF = 100;
let ready: Promise<void> | null = null;

/** Loads the canvas fonts into the document so a 2D context can measure exactly what troika draws. */
export function loadMeasureFonts(): Promise<void> {
  ready ??= (async () => {
    await Promise.all(
      (Object.keys(FONTS) as FontId[]).map(async (id) => {
        const face = new FontFace(FAMILY[id], `url(${FONTS[id]})`);
        document.fonts.add(await face.load());
      }),
    );
    const ctx = document.createElement("canvas").getContext("2d");
    if (!ctx) return;
    const cache = new Map<string, number>();
    setMeasure((font, size, text) => {
      const key = `${font}\u0000${text}`;
      let w = cache.get(key);
      if (w === undefined) {
        ctx.font = `${REF}px ${FAMILY[font]}`;
        w = ctx.measureText(text).width;
        if (cache.size > 50_000) cache.clear();
        cache.set(key, w);
      }
      return (w * size) / REF;
    });
  })();
  return ready;
}
