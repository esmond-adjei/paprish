"use client";

import { CircleHelp, Monitor, Moon, PanelLeft, Search, Sun } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { paperMeta } from "@/lib/describe";
import { type ThemeChoice, useMap } from "@/state/store";

const NEXT_THEME: Record<ThemeChoice, ThemeChoice> = {
  system: "light",
  light: "dark",
  dark: "system",
};
const THEME_LABEL: Record<ThemeChoice, string> = { system: "system", light: "light", dark: "dark" };
const THEME_ICON = { system: Monitor, light: Sun, dark: Moon };

export const iconButton =
  "inline-flex size-9 items-center justify-center text-body hover:bg-hover hover:text-ink aria-pressed:bg-hover aria-pressed:text-ink";

export function ThemeButton() {
  const theme = useMap((s) => s.theme);
  const ThemeIcon = THEME_ICON[theme];
  return (
    <button
      type="button"
      className={iconButton}
      onClick={() => useMap.getState().setTheme(NEXT_THEME[theme])}
      aria-label={`Theme: ${THEME_LABEL[theme]}. Switch to ${THEME_LABEL[NEXT_THEME[theme]]}`}
      title={`Theme: ${THEME_LABEL[theme]}`}
    >
      <ThemeIcon className="size-[18px]" strokeWidth={1.75} />
    </button>
  );
}

export interface TopBarProps {
  paper: { title: string; authors?: string[]; venue?: string | null; year?: number | null };
  /** False while no map is on screen, which hides the map's own controls. */
  map?: boolean;
  children?: ReactNode;
}

export function TopBar({ paper, map = true, children }: TopBarProps) {
  const outlineOpen = useMap((s) => s.outlineOpen);
  const panel = useMap((s) => s.panel);
  return (
    <header className="relative z-30 flex h-14 shrink-0 items-center gap-3 border-b border-line bg-page px-3">
      {map && (
        <button
          type="button"
          className={iconButton}
          aria-pressed={outlineOpen}
          aria-label={outlineOpen ? "Hide outline" : "Show outline"}
          title="Outline"
          onClick={() => useMap.getState().setOutline(!outlineOpen)}
        >
          <PanelLeft className="size-[18px]" strokeWidth={1.75} />
        </button>
      )}
      <Link
        href="/"
        className="px-1 font-mono text-[15px] text-ink no-underline hover:text-accent"
        title="Back to your library"
      >
        paprish
      </Link>
      <span className="h-5 w-px bg-line" aria-hidden />
      <div className="min-w-0 flex-1">
        <h1 className="truncate font-sans text-[15px] font-medium text-ink" title={paper.title}>
          {paper.title}
        </h1>
        <p className="truncate text-[13px] leading-4 text-muted">{paperMeta(paper)}</p>
      </div>
      {map && (
        <>
          <button
            type="button"
            onClick={() => useMap.getState().setPanel(panel === "search" ? null : "search")}
            className="flex h-9 w-56 items-center gap-2 border border-line bg-surface px-3 text-left text-[14px] text-muted hover:border-line-strong"
            aria-label="Search the paper"
            aria-keyshortcuts="Control+K Meta+K"
            data-testid="open-search"
          >
            <Search className="size-4" strokeWidth={1.75} />
            <span className="flex-1">Search the map</span>
            <kbd className="font-mono text-[12px] text-icon">Ctrl K</kbd>
          </button>
          <button
            type="button"
            className={`${iconButton} w-auto gap-1.5 px-2.5 text-[14px]`}
            aria-pressed={panel === "key"}
            aria-expanded={panel === "key"}
            aria-controls="map-key"
            onClick={() => useMap.getState().setPanel(panel === "key" ? null : "key")}
          >
            <CircleHelp className="size-[18px]" strokeWidth={1.75} />
            Key
          </button>
        </>
      )}
      {children}
      <ThemeButton />
    </header>
  );
}
