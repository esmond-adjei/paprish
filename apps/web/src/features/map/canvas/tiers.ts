export type Tier = "far" | "map";

export const ZOOM_MIN = 0.02;
export const ZOOM_MAX = 6;

/** Below this zoom topic text is too small to read, so labels switch to a fixed screen size. */
export const FAR_BELOW = 0.42;

export const tierOf = (zoom: number): Tier => (zoom < FAR_BELOW ? "far" : "map");

/** Far-tier labels: main topics always, subtopics only when this important. */
export const FAR_LABEL_IMPORTANCE = 0.8;
