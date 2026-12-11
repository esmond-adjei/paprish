export type Tier = "far" | "mid" | "near" | "close";

export const ZOOM_MIN = 0.004;
export const ZOOM_MAX = 8;

export function tierOf(zoom: number): Tier {
  if (zoom < 0.45) return "far";
  if (zoom < 1.6) return "mid";
  if (zoom < 3.2) return "near";
  return "close";
}

/** Far-tier labels appear only for the most important nodes. */
export const FAR_LABEL_IMPORTANCE = 0.8;

const MIN_PX = 13.5;
const BANDS = [0.45, 0.55, 0.7, 0.9, 1.2];

/** Mid-tier label size in world units: stepped zoom bands, each sized so text never drops below 13px. */
export function midLabelSize(zoom: number): number {
  let low = BANDS[0] ?? 0.45;
  for (const b of BANDS) if (zoom >= b) low = b;
  return Math.round((MIN_PX / low) * 10) / 10;
}

export const tierKey = (zoom: number) => {
  const t = tierOf(zoom);
  return t === "mid" ? `mid${midLabelSize(zoom)}` : t;
};
