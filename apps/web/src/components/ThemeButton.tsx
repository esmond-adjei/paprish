"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { type ThemeChoice, useThemeChoice } from "@/stores/theme";
import { iconButton } from "./iconButton";

const NEXT_THEME: Record<ThemeChoice, ThemeChoice> = {
  system: "light",
  light: "dark",
  dark: "system",
};
const THEME_LABEL: Record<ThemeChoice, string> = { system: "system", light: "light", dark: "dark" };
const THEME_ICON = { system: Monitor, light: Sun, dark: Moon };

export function ThemeButton() {
  const theme = useThemeChoice((s) => s.theme);
  const ThemeIcon = THEME_ICON[theme];
  return (
    <button
      type="button"
      className={iconButton}
      onClick={() => useThemeChoice.getState().setTheme(NEXT_THEME[theme])}
      aria-label={`Theme: ${THEME_LABEL[theme]}. Switch to ${THEME_LABEL[NEXT_THEME[theme]]}`}
      title={`Theme: ${THEME_LABEL[theme]}`}
    >
      <ThemeIcon className="size-[18px]" strokeWidth={1.75} />
    </button>
  );
}
