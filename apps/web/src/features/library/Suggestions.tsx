"use client";

import { Check, ChevronRight, ExternalLink, Plus } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/Button";
import { api, explain } from "@/lib/api";
import { useFiling } from "@/stores/filing";
import type { PaperRecord, PaperSuggestion } from "@/types/library";

type Adding =
  | { state: "adding" }
  | { state: "added"; id: string }
  | { state: "failed"; why: string };

const keyOf = (s: PaperSuggestion) => s.arxiv_id ?? s.doi ?? s.title;

function metaOf(s: PaperSuggestion): string {
  const authors = s.authors ?? [];
  return [
    authors.slice(0, 2).join(", ") + (authors.length > 2 ? " et al." : ""),
    s.year,
    s.cited_by ? `cited by ${s.cited_by.toLocaleString()}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Papers the assistant found, as one reading list: each is added or opened from its row. */
export function Suggestions({
  suggestions,
  heldOf,
  onOpen,
}: {
  suggestions: PaperSuggestion[];
  heldOf: (s: PaperSuggestion) => PaperRecord | undefined;
  onOpen: (paperId: string) => void;
}) {
  const [adds, setAdds] = useState<Record<string, Adding>>({});
  const idOf = (s: PaperSuggestion) => {
    const mine = adds[keyOf(s)];
    return mine?.state === "added" ? mine.id : (heldOf(s)?.id ?? null);
  };
  const add = async (s: PaperSuggestion) => {
    if (!s.arxiv_id) return;
    const put = (next: Adding) => setAdds((was) => ({ ...was, [keyOf(s)]: next }));
    put({ state: "adding" });
    try {
      put({ state: "added", id: (await api.addArxiv(s.arxiv_id)).paper.id });
      useFiling.getState().changed();
    } catch (e) {
      put({ state: "failed", why: explain(e) });
    }
  };
  const held = suggestions.filter((s) => idOf(s) !== null).length;
  const left = suggestions.filter((s) => s.arxiv_id && idOf(s) === null);
  const busy = Object.values(adds).some((a) => a.state === "adding");
  const count = suggestions.length;

  return (
    <section
      aria-label="Papers found"
      className="mt-3 overflow-hidden rounded-md border border-line-strong bg-surface"
    >
      <div className="flex min-h-10 items-center gap-2 border-b border-line bg-subtle py-1.5 pr-1.5 pl-3 text-caption text-muted">
        <span className="min-w-0 flex-1 fade-end">
          <span className="text-ink">
            {count} {count === 1 ? "paper" : "papers"}
          </span>
          {held > 0 &&
            ` · ${held === count ? (count === 1 ? "" : "all ") : `${held} `}in your library`}
        </span>
        {left.length > 1 && (
          <Button
            size="sm"
            variant="ghost"
            icon={Plus}
            loading={busy}
            onClick={async () => {
              // One at a time, as arXiv asks of its readers.
              for (const s of left) await add(s);
            }}
          >
            Add all {left.length}
          </Button>
        )}
      </div>
      <ul aria-label="Papers to read" className="divide-y divide-line">
        {suggestions.map((s) => (
          <Row
            key={keyOf(s)}
            suggestion={s}
            adding={adds[keyOf(s)]}
            have={idOf(s)}
            onAdd={() => void add(s)}
            onOpen={onOpen}
          />
        ))}
      </ul>
    </section>
  );
}

function Row({
  suggestion: s,
  adding,
  have,
  onAdd,
  onOpen,
}: {
  suggestion: PaperSuggestion;
  adding: Adding | undefined;
  have: string | null;
  onAdd: () => void;
  onOpen: (paperId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const abstract = useId();
  const meta = metaOf(s);
  const title = <span className="font-medium text-ink">{s.title}</span>;
  return (
    <li className="group/paper grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-x-2 py-2.5 pr-1.5 pl-3">
      <div className="min-w-0 pt-0.5 text-ui leading-snug">
        {s.abstract ? (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={abstract}
            title={open ? "Hide the abstract" : "Show the abstract"}
            className="block w-full rounded-xs text-left"
            onClick={() => setOpen(!open)}
          >
            {title}
            <ChevronRight
              className={`ml-1 inline size-3.5 align-[-2px] text-muted transition-transform group-hover/paper:text-ink ${open ? "rotate-90" : ""}`}
              strokeWidth={2}
              aria-hidden
            />
          </button>
        ) : (
          title
        )}
      </div>
      <div className="flex h-control-sm items-center">
        {have ? (
          <Button size="sm" variant="ghost" onClick={() => onOpen(have)} title="In your library">
            <Check className="size-3.5 text-success" strokeWidth={2} aria-hidden />
            Open
          </Button>
        ) : (
          s.arxiv_id && (
            <Button size="sm" icon={Plus} loading={adding?.state === "adding"} onClick={onAdd}>
              Add
            </Button>
          )
        )}
        {s.url && (
          <a
            href={s.url}
            target="_blank"
            rel="noreferrer"
            aria-label={s.arxiv_id ? "See it on arXiv" : "See its page"}
            title={s.arxiv_id ? "See it on arXiv" : "See its page"}
            className="grid size-control-sm place-items-center rounded-sm text-icon hover:bg-hover hover:text-ink"
          >
            <ExternalLink className="size-3.5" strokeWidth={1.75} aria-hidden />
          </a>
        )}
      </div>
      {meta && <p className="col-span-2 mt-0.5 mr-1.5 fade-end text-caption text-muted">{meta}</p>}
      {s.why && <p className="col-span-2 mt-1 pr-1.5 text-caption text-body">{s.why}</p>}
      {open && s.abstract && (
        <p
          id={abstract}
          className="col-span-2 mt-2 mr-1.5 border-l-2 border-line-strong pl-2.5 text-caption leading-relaxed text-muted"
        >
          {s.abstract}
        </p>
      )}
      {adding?.state === "failed" && (
        <p role="alert" className="col-span-2 mt-1.5 text-caption text-danger">
          {adding.why}
        </p>
      )}
    </li>
  );
}
