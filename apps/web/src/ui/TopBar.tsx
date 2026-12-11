"use client";

import { CircleHelp, Monitor, Moon, PanelLeft, Search, Sun } from "lucide-react";
import { type ThemeChoice, useMap } from "@/state/store";
import type { PaperGraph } from "@/types/papergraph";

const NEXT_THEME: Record<ThemeChoice, ThemeChoice> = {
  system: "light",
  light: "dark",
  dark: "system",
};
const THEME_LABEL: Record<ThemeChoice, string> = { system: "system", light: "light", dark: "dark" };
const THEME_ICON = { system: Monitor, light: Sun, dark: Moon };

export const iconButton =
  "inline-flex size-9 items-center justify-center text-body hover:bg-hover hover:text-ink aria-pressed:bg-hover aria-pressed:text-ink";

export function TopBar({ graph }: { graph: PaperGraph }) {
  const theme = useMap((s) => s.theme);
  const outlineOpen = useMap((s) => s.outlineOpen);
  const panel = useMap((s) => s.panel);
  const ThemeIcon = THEME_ICON[theme];
  const { paper } = graph;
  const meta = [
    paper.authors?.[0]
      ? `${paper.authors[0]}${(paper.authors.length ?? 0) > 1 ? " et al." : ""}`
      : null,
    paper.venue,
    paper.year,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <header className="relative z-30 flex h-14 shrink-0 items-center gap-3 border-b border-line bg-page px-3">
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
      <span className="font-mono text-[15px] text-ink">paprish</span>
      <span className="h-5 w-px bg-line" aria-hidden />
      <div className="min-w-0 flex-1">
        <h1 className="truncate font-sans text-[15px] font-medium text-ink" title={paper.title}>
          {paper.title}
        </h1>
        {meta && <p className="truncate text-[13px] leading-4 text-muted">{meta}</p>}
      </div>
      <button
        type="button"
        onClick={() => useMap.getState().setPanel(panel === "search" ? null : "search")}
        className="flex h-9 w-72 items-center gap-2 border border-line bg-surface px-3 text-left text-[14px] text-muted hover:border-line-strong"
        aria-label="Search the paper"
        aria-keyshortcuts="Control+K Meta+K"
        data-testid="open-search"
      >
        <Search className="size-4" strokeWidth={1.75} />
        <span className="flex-1">Search the paper</span>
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
      <button
        type="button"
        className={iconButton}
        onClick={() => useMap.getState().setTheme(NEXT_THEME[theme])}
        aria-label={`Theme: ${THEME_LABEL[theme]}. Switch to ${THEME_LABEL[NEXT_THEME[theme]]}`}
        title={`Theme: ${THEME_LABEL[theme]}`}
      >
        <ThemeIcon className="size-[18px]" strokeWidth={1.75} />
      </button>
    </header>
  );
}
