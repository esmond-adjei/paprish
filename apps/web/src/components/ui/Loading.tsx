"use client";

import { Loader2 } from "lucide-react";
import { type CSSProperties, type ReactNode, useEffect, useState } from "react";

/** Renders its children only after a pause, so waits under a second show nothing. */
export function Delayed({ ms = 400, children }: { ms?: number; children: ReactNode }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setShown(true), ms);
    return () => window.clearTimeout(t);
  }, [ms]);
  return shown ? children : null;
}

/** A placeholder block in the shape of content that is on its way. */
export function Skeleton({ className = "", style }: { className?: string; style?: CSSProperties }) {
  return (
    <span
      aria-hidden
      style={style}
      className={`block bg-hover motion-safe:animate-pulse ${className}`}
    />
  );
}

/** Wraps skeletons so assistive technology hears one "Loading" instead of empty shapes. */
export function Loading({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="status" aria-busy className="contents">
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

export function Spinner({ label, className = "size-4" }: { label?: string; className?: string }) {
  return (
    <span role={label ? "status" : undefined} className="inline-flex items-center gap-2 text-muted">
      <Loader2 className={`animate-spin ${className}`} strokeWidth={1.75} aria-hidden />
      {label && <span className="text-caption">{label}</span>}
    </span>
  );
}

/** A three by three grid of dots that ripple while the model works. */
export function Dots({ className = "" }: { className?: string }) {
  return (
    <span aria-hidden className={`inline-grid shrink-0 grid-cols-3 gap-[2px] ${className}`}>
      {Array.from({ length: 9 }, (_, i) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: the dots are fixed and never reorder
          key={i}
          className="dot size-[3px] bg-current"
          style={{ animationDelay: `${((i % 3) + Math.floor(i / 3)) * 120}ms` }}
        />
      ))}
    </span>
  );
}

/** What the model is doing now, with the dots beside it. */
export function Working({ label, className = "" }: { label: string; className?: string }) {
  return (
    <span
      role="status"
      className={`inline-flex items-center gap-2 text-ui text-muted ${className}`}
    >
      <Dots />
      <span className="shimmer">{label}</span>
    </span>
  );
}

export interface ProgressProps {
  label: string;
  /** 0 to 1; leave it out when the length of the wait is unknown. */
  value?: number;
  /** What is happening now, such as "Reading sections". */
  stage?: string;
}

/** A thin bar for long waits that names the current stage. */
export function Progress({ label, value, stage }: ProgressProps) {
  const pct = value === undefined ? undefined : Math.round(Math.min(1, Math.max(0, value)) * 100);
  return (
    <div className="grid grid-cols-1 gap-1.5">
      <div className="flex items-baseline justify-between gap-3 text-caption">
        <span className="fade-end min-w-0 flex-1 overflow-hidden whitespace-nowrap text-body">
          {stage ?? label}
        </span>
        {pct !== undefined && <span className="font-mono text-muted tabular-nums">{pct}%</span>}
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuetext={stage}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        className="relative h-1 overflow-hidden bg-hover"
      >
        <span
          className={`absolute inset-y-0 left-0 bg-accent ${pct === undefined ? "w-1/3 motion-safe:animate-[indeterminate_1.4s_ease-in-out_infinite]" : `transition-[width] duration-300 ${pct < 100 ? "progress-live" : ""}`}`}
          style={pct === undefined ? undefined : { width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
