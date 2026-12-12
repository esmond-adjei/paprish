"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { type ThemeChoice, useThemeChoice } from "@/stores/theme";
import { IconButton } from "./ui/IconButton";

const NEXT_THEME: Record<ThemeChoice, ThemeChoice> = {
  system: "light",
  light: "dark",
  dark: "system",
};
const THEME_LABEL: Record<ThemeChoice, string> = { system: "system", light: "light", dark: "dark" };
const THEME_ICON = { system: Monitor, light: Sun, dark: Moon };

export function ThemeButton() {
  const theme = useThemeChoice((s) => s.theme);
  return (
    <IconButton
      icon={THEME_ICON[theme]}
      label={`Theme: ${THEME_LABEL[theme]}. Switch to ${THEME_LABEL[NEXT_THEME[theme]]}`}
      onClick={() => useThemeChoice.getState().setTheme(NEXT_THEME[theme])}
    />
  );
}
