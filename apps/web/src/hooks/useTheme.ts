"use client";

import { useEffect, useState } from "react";
import { type Palette, readPalette } from "@/lib/palette";
import { useLook } from "@/stores/look";
import { type ThemeChoice, useThemeChoice } from "@/stores/theme";

const KEY = "paprish.theme";

/** Applies the theme choice to <html> and returns the resolved canvas palette. */
export function useTheme(): Palette | null {
  const theme = useThemeChoice((s) => s.theme);
  const look = useLook((s) => s.look);
  const [palette, setPalette] = useState<Palette | null>(null);

  useEffect(() => {
    const saved = localStorage.getItem(KEY) as ThemeChoice | null;
    if (saved === "light" || saved === "dark") useThemeChoice.getState().setTheme(saved);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === "system") {
      delete root.dataset.theme;
      localStorage.removeItem(KEY);
    } else {
      root.dataset.theme = theme;
      localStorage.setItem(KEY, theme);
    }
    setPalette(readPalette());
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setPalette(readPalette());
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [theme]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new look changes the colours the palette reads
  useEffect(() => {
    setPalette(readPalette());
  }, [look]);

  return palette;
}
