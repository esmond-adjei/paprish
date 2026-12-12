import { create } from "zustand";

export type ThemeChoice = "system" | "light" | "dark";

interface ThemeState {
  theme: ThemeChoice;
  setTheme: (theme: ThemeChoice) => void;
}

export const useThemeChoice = create<ThemeState>()((set) => ({
  theme: "system",
  setTheme: (theme) => set({ theme }),
}));
