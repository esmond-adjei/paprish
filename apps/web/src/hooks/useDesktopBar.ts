"use client";

import { type CSSProperties, useEffect, useState } from "react";

/** In the desktop app the top bar is the window's title bar: it drags the window and clears the window buttons. */
const BAR: CSSProperties = {
  paddingLeft: "env(titlebar-area-x, 0px)",
  paddingRight: "calc(100vw - env(titlebar-area-x, 0px) - env(titlebar-area-width, 100vw))",
  WebkitAppRegion: "drag",
} as CSSProperties;

// Whole groups opt out: a press in the gap between two buttons would otherwise move the window.
export const NO_DRAG =
  "[&_:is(a,button,input,[role=tab],[role=group],[draggable=true])]:[-webkit-app-region:no-drag]";

function hex(color: string): string {
  const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (!ctx) return "#000000";
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 1, 1);
  const [r = 0, g = 0, b = 0] = ctx.getImageData(0, 0, 1, 1).data;
  return `#${[r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
}

/** Style for the bar, and sends its colours to the window buttons whenever `colors` changes. */
export function useDesktopBar(bar: HTMLElement | null, colors: unknown): CSSProperties | undefined {
  const [desktop, setDesktop] = useState(false);
  useEffect(() => setDesktop(Boolean(window.paprish?.desktop)), []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: colors stands for the theme the bar is drawn in
  useEffect(() => {
    if (!bar || !window.paprish) return;
    const muted = getComputedStyle(document.documentElement).getPropertyValue("--color-muted");
    window.paprish.titleBar(hex(getComputedStyle(bar).backgroundColor), hex(muted));
  }, [bar, colors]);
  return desktop ? BAR : undefined;
}
