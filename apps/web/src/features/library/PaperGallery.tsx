"use client";

import { Network } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Menu } from "@/components/Menu";
import { api, isBusy } from "@/lib/api";
import type { PaperRecord } from "@/types/library";
import { PAPER_DRAG } from "./folderPaths";
import { kindOf } from "./kinds";
import { authorShort } from "./PaperTable";
import { isReading, MapBadge, Pick } from "./parts";

/** `pick` is the paper's type icon, which turns into its checkbox under the pointer. */
function Thumbnail({ paper, pick }: { paper: PaperRecord; pick: ReactNode }) {
  const [failed, setFailed] = useState(false);
  const kind = kindOf(paper);
  return (
    <div className="relative aspect-[1/1.3] overflow-hidden rounded-sm border border-line bg-subtle">
      {paper.has_pdf && !failed ? (
        // biome-ignore lint/performance/noImgElement: the API serves and caches its own previews
        <img
          src={api.thumbnailUrl(paper.id)}
          alt=""
          loading="lazy"
          draggable={false}
          onError={() => setFailed(true)}
          className="page-preview size-full bg-white object-cover object-top"
        />
      ) : (
        <div className="grid size-full place-items-center">
          <kind.icon className="size-8 text-icon opacity-50" strokeWidth={1.25} aria-hidden />
        </div>
      )}
      <span className="absolute bottom-1.5 left-1.5 rounded-sm bg-surface shadow-(--overlay-shadow)">
        {pick}
      </span>
      {/* Work under way or a failure gets a badge; a ready map, a quiet icon facing the type's. */}
      {!paper.graph_version || isBusy(paper) || paper.status === "failed" ? (
        <span className="absolute right-1.5 bottom-1.5">
          <MapBadge paper={paper} />
        </span>
      ) : (
        <span
          title="Map ready"
          className="absolute right-1.5 bottom-1.5 grid size-control-sm place-items-center rounded-sm bg-surface text-success shadow-(--overlay-shadow)"
        >
          <Network className="size-4" strokeWidth={2} aria-hidden />
          <span className="sr-only">Map ready</span>
        </span>
      )}
    </div>
  );
}

/** Papers as cards with a preview of their first page; double-click, or Enter on a title, opens one. */
export function PaperGallery({
  papers,
  chosen,
  onChoose,
  selected,
  onSelect,
  onOpen,
  menu,
}: {
  papers: PaperRecord[];
  chosen: ReadonlySet<string>;
  onChoose: (id: string) => void;
  selected: string | null;
  onSelect: (id: string) => void;
  onOpen: (paper: PaperRecord) => void;
  menu: (paper: PaperRecord, item: string) => ReactNode;
}) {
  const selecting = chosen.size > 0;
  return (
    <ul
      data-testid="paper-gallery"
      className="grid grid-cols-[repeat(auto-fill,minmax(11.25rem,1fr))] gap-x-3 gap-y-4 p-gutter"
    >
      {papers.map((p) => {
        const on = selected === p.id;
        const meta = [authorShort(p), p.year].filter(Boolean).join(" · ");
        return (
          // biome-ignore lint/a11y/useKeyWithClickEvents: the title button carries the keyboard path
          <li
            key={p.id}
            data-on={on || undefined}
            data-presence="open"
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData(PAPER_DRAG, p.id);
              e.dataTransfer.effectAllowed = "move";
            }}
            onClick={(e) => {
              if (!(e.target as Element).closest("label, [aria-expanded]")) onSelect(p.id);
            }}
            onDoubleClick={() => onOpen(p)}
            className="group relative grid cursor-default content-start gap-2 rounded-md p-1.5 select-none hover:bg-hover data-on:bg-selected"
          >
            <Thumbnail
              paper={p}
              pick={
                <Pick
                  paper={p}
                  selecting={selecting}
                  checked={chosen.has(p.id)}
                  onChange={() => onChoose(p.id)}
                />
              }
            />
            <div className="min-w-0 px-0.5">
              <div className="grid min-w-0 gap-0.5">
                <button
                  type="button"
                  aria-current={on || undefined}
                  onKeyDown={(e) => e.key === "Enter" && onOpen(p)}
                  className={`fade-lines-2 text-left text-ui leading-snug ${isReading(p) ? "text-muted" : "text-ink"}`}
                  title={p.title}
                >
                  {p.title}
                </button>
                {meta && <p className="fade-end text-caption text-muted">{meta}</p>}
              </div>
            </div>
            <span className="absolute top-2.5 right-2.5 rounded-sm bg-surface opacity-0 shadow-(--overlay-shadow) group-hover:opacity-100 group-data-on:opacity-100 has-focus-visible:opacity-100 has-aria-expanded:opacity-100">
              <Menu label={`Actions for ${p.title}`} size="sm">
                {(item) => menu(p, item)}
              </Menu>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
