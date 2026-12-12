import { create } from "zustand";

export type Density = "comfortable" | "compact";

const KEY = "paprish.density";

interface DensityState {
  density: Density;
  setDensity: (density: Density) => void;
}

export const useDensity = create<DensityState>()((set) => ({
  density: "comfortable",
  setDensity: (density) => {
    localStorage.setItem(KEY, density);
    set({ density });
  },
}));

export const savedDensity = (): Density =>
  localStorage.getItem(KEY) === "compact" ? "compact" : "comfortable";
