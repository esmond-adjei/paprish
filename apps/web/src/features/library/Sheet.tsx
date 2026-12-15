"use client";

import { useState } from "react";
import type { PaperRecord } from "@/types/library";
import { kindOf } from "./kinds";

/** A paper's first page as a small sheet, or its kind's icon when there is no PDF. */
export function Sheet({
  paper,
  src,
  className = "",
}: {
  paper: PaperRecord;
  src: string;
  className?: string;
}) {
  const [broken, setBroken] = useState(false);
  const kind = kindOf(paper);
  return (
    <span
      className={`relative block aspect-3/4 overflow-hidden rounded-xs border border-line-strong bg-surface ${className}`}
    >
      {paper.has_pdf && !broken ? (
        // biome-ignore lint/performance/noImgElement: served by the local API
        <img
          src={src}
          alt=""
          loading="lazy"
          draggable={false}
          className="size-full object-cover object-top dark:brightness-90"
          onError={() => setBroken(true)}
        />
      ) : (
        <span className="grid size-full place-items-center">
          <kind.icon
            className="size-1/3"
            style={{ color: kind.color }}
            strokeWidth={1.25}
            aria-hidden
          />
        </span>
      )}
    </span>
  );
}
