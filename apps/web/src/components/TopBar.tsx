"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Wordmark } from "@/components/Logo";
import { paperMeta } from "@/lib/describe";
import { ThemeButton } from "./ThemeButton";

export interface TopBarProps {
  paper: { title: string; authors?: string[]; venue?: string | null; year?: number | null };
  /** Controls before the name, such as the map's outline toggle. */
  start?: ReactNode;
  children?: ReactNode;
}

export function TopBar({ paper, start, children }: TopBarProps) {
  return (
    <header className="relative z-30 flex h-14 shrink-0 items-center gap-3 border-b border-line bg-page px-3">
      {start}
      <Link
        href="/"
        className="px-1 text-reading text-ink no-underline hover:opacity-80"
        title="Back to your library"
      >
        <Wordmark />
      </Link>
      <span className="h-5 w-px bg-line" aria-hidden />
      <div className="min-w-0 flex-1">
        <h1 className="fade-end font-sans text-reading font-medium text-ink" title={paper.title}>
          {paper.title}
        </h1>
        <p className="fade-end text-caption leading-4 text-muted">{paperMeta(paper)}</p>
      </div>
      {children}
      <ThemeButton />
    </header>
  );
}
