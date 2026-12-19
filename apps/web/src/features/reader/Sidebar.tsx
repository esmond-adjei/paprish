"use client";

import {
  BookA,
  ChevronRight,
  Download,
  GalleryVertical,
  Highlighter,
  ListTree,
  RefreshCw,
  Underline,
} from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { memo, useEffect, useRef, useState } from "react";
import { MathText } from "@/components/MathText";
import { Button } from "@/components/ui/Button";
import { SearchField } from "@/components/ui/Field";
import { IconButton } from "@/components/ui/IconButton";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { cleanSection } from "@/lib/describe";
import { QUOTE_MIME, type QuoteAttrs } from "@/stores/noteInbox";
import type { DocModel } from "@/types/docmodel";
import type { Term } from "@/types/library";
import { type Group, type Mark, OWN } from "./highlights";

export type Tab = "highlights" | "terms" | "pages" | "outline";
export const TABS: [Tab, string, typeof Highlighter][] = [
  ["outline", "Outline", ListTree],
  ["pages", "Pages", GalleryVertical],
  ["highlights", "Highlights", Highlighter],
  ["terms", "Terms", BookA],
];

export interface SidebarProps {
  tab: Tab;
  pdf: PDFDocumentProxy | null;
  doc: DocModel | null;
  page: number;
  marks: Mark[];
  mainOnly: boolean;
  onMainOnly: (on: boolean) => void;
  /** Whether the map's highlights are drawn on the PDF; the reader's own always are. */
  mapShown: boolean;
  onShowMap: () => void;
  groups: Group[];
  hidden: Set<string>;
  onToggleGroup: (key: string) => void;
  active: string | null;
  onMark: (mark: Mark) => void;
  onGo: (page: number, y?: number) => void;
  onExport: () => void;
  /** The notebook quote a highlight becomes when dragged out; null for map topics. */
  quoteFor: (mark: Mark) => QuoteAttrs | null;
  /** Null until the terms have been looked for. */
  terms: Term[] | null;
  underline: boolean;
  onUnderline: (on: boolean) => void;
  findingTerms: boolean;
  onFindTerms: () => void;
  onTerm: (term: Term) => void;
}

export function Sidebar(props: SidebarProps) {
  const { tab, pdf, doc, page, onGo } = props;
  const termTools = tab === "terms" && Boolean(props.terms?.length);
  const canSave = tab === "highlights" && props.groups.some((g) => g.key === OWN);
  return (
    <div className="flex h-full flex-col" data-search-scope>
      <div className="flex h-control shrink-0 items-center gap-0.5 pr-1.5 pl-3">
        <h2 className="flex-1 font-sans text-caption font-medium text-muted">
          {TABS.find(([key]) => key === tab)?.[1]}
        </h2>
        {canSave && (
          <IconButton
            icon={Download}
            size="sm"
            label="Save highlights and notes"
            onClick={props.onExport}
          />
        )}
        {termTools && (
          <>
            <IconButton
              icon={Underline}
              size="sm"
              label="Underline in the PDF"
              pressed={props.underline}
              onClick={() => props.onUnderline(!props.underline)}
            />
            <IconButton
              icon={RefreshCw}
              size="sm"
              label={props.findingTerms ? "Finding the terms again" : "Find the terms again"}
              disabled={props.findingTerms}
              className={props.findingTerms ? "[&>svg]:animate-spin" : ""}
              onClick={props.onFindTerms}
            />
          </>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {tab === "highlights" && <Highlights {...props} />}
        {tab === "terms" && <Terms {...props} />}
        {tab === "pages" && pdf && (
          <ol className="flex flex-col items-center gap-4 py-4">
            {Array.from({ length: pdf.numPages }, (_, i) => i + 1).map((n) => (
              <Thumb key={n} pdf={pdf} n={n} current={n === page} onGo={onGo} />
            ))}
          </ol>
        )}
        {tab === "outline" && <Outline doc={doc} page={page} onGo={onGo} />}
      </div>
    </div>
  );
}

function Highlights({
  marks,
  groups,
  hidden,
  mainOnly,
  onMainOnly,
  mapShown,
  onShowMap,
  onToggleGroup,
  active,
  onMark,
  quoteFor,
}: SidebarProps) {
  const fromMap = groups.some((g) => g.key !== OWN);
  // Rows re-render only when their own mark changes; a paper's map can give hundreds.
  const latest = useRef({ onMark, quoteFor });
  latest.current = { onMark, quoteFor };
  const [act] = useState<RowActions>(() => ({
    open: (m) => latest.current.onMark(m),
    quote: (m) => latest.current.quoteFor(m),
  }));
  return (
    <>
      <div className="grid gap-2.5 border-b border-line px-3 pt-1 pb-3">
        <fieldset className="flex flex-wrap gap-1.5">
          <legend className="sr-only">Show or hide highlights</legend>
          {groups.map((g) => {
            const on = !hidden.has(g.key);
            return (
              <button
                key={g.key}
                type="button"
                aria-pressed={on}
                className={`flex h-6 items-center gap-1.5 rounded-full border px-2.5 text-caption transition-colors ${on ? "border-line-strong bg-surface text-ink" : "border-dashed border-line text-muted hover:text-ink"}`}
                onClick={() => onToggleGroup(g.key)}
              >
                <span
                  aria-hidden
                  className="size-2 rounded-full"
                  style={
                    on ? { background: g.colour } : { boxShadow: `inset 0 0 0 1.5px ${g.colour}` }
                  }
                />
                {g.label}
                <span className="text-muted tabular-nums">{g.count}</span>
              </button>
            );
          })}
        </fieldset>
        {fromMap && (
          <SegmentedControl
            label="Which of the map's points"
            size="sm"
            value={mainOnly ? "main" : "all"}
            onChange={(v) => onMainOnly(v === "main")}
            options={[
              { value: "all", label: "All points" },
              { value: "main", label: "Main points" },
            ]}
          />
        )}
        {fromMap && !mapShown && (
          <p className="text-caption text-muted">
            The map's highlights are off in the PDF; yours still show.{" "}
            <button type="button" className="text-accent hover:underline" onClick={onShowMap}>
              Show them
            </button>
          </p>
        )}
      </div>
      {marks.length === 0 && (
        <p className="p-4 text-ui text-muted">
          {groups.length
            ? "All highlights are hidden."
            : "Select text in the PDF to highlight it or comment on it."}
        </p>
      )}
      <ul>
        {marks.map((m) => (
          <MarkRow key={m.key} mark={m} current={m.id === active} act={act} />
        ))}
      </ul>
    </>
  );
}

interface RowActions {
  open: (m: Mark) => void;
  quote: SidebarProps["quoteFor"];
}

const MarkRow = memo(function MarkRow({
  mark: m,
  current,
  act,
}: {
  mark: Mark;
  current: boolean;
  act: RowActions;
}) {
  return (
    <li className="border-b border-line">
      <button
        type="button"
        draggable={m.kind === "own"}
        onDragStart={(e) => {
          const quote = act.quote(m);
          if (!quote) return;
          e.dataTransfer.setData(QUOTE_MIME, JSON.stringify(quote));
          e.dataTransfer.setData("text/plain", m.quote);
          e.dataTransfer.effectAllowed = "copy";
        }}
        aria-current={current ? "true" : undefined}
        className="flex w-full gap-2.5 px-3 py-2.5 text-left hover:bg-hover aria-[current]:bg-accent-pale"
        onClick={() => act.open(m)}
      >
        <span className="w-1 shrink-0" style={{ background: m.colour }} />
        <span className="min-w-0">
          {m.label && <span className="block text-ui text-ink">{m.label}</span>}
          <span className="quote fade-lines-2 text-caption">{m.quote}</span>
          <span className="text-caption text-muted">Page {m.page}</span>
        </span>
      </button>
    </li>
  );
});

function Terms({ doc, terms, findingTerms, onFindTerms, onTerm }: SidebarProps) {
  if (!terms?.length)
    return (
      <div className="p-4 text-ui text-muted">
        <p>
          {findingTerms
            ? "Finding the key terms. This can take a few minutes. Keep reading in the meantime."
            : terms
              ? "No key terms were found."
              : "Point at an underlined term in the PDF to see what it means."}
        </p>
        <Button className="mt-4" disabled={findingTerms || !doc} onClick={onFindTerms}>
          Find key terms
        </Button>
      </div>
    );
  return <TermList terms={terms} onTerm={onTerm} />;
}

// "$\\epsilon$-greedy" sorts and matches as "epsilon-greedy".
const plain = (s: string) => s.replace(/[$\\{}]/g, "").toLowerCase();

/** Term names to search; a meaning shows only once its term is clicked. */
function TermList({ terms, onTerm }: { terms: Term[]; onTerm: (term: Term) => void }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const q = query.trim().toLowerCase();
  const shown = [...terms]
    .sort((a, b) => plain(a.term).localeCompare(plain(b.term)))
    .filter((t) => !q || plain(t.term).includes(q) || t.forms.some((f) => f.includes(q)));
  return (
    <>
      <div className="sticky top-0 z-10 bg-page p-2">
        <SearchField label="Find a term" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      {!shown.length && <p className="px-3 py-2 text-caption text-muted">No term matches.</p>}
      <ul className="flex flex-col gap-px px-1.5 pb-2">
        {shown.map((t) => {
          const on = open === t.term;
          return (
            <li key={t.term}>
              <button
                type="button"
                aria-expanded={on}
                className="flex h-row w-full items-center gap-1.5 rounded-sm px-1.5 text-left text-ui text-ink hover:bg-hover aria-expanded:bg-surface"
                onClick={() => setOpen(on ? null : t.term)}
              >
                <ChevronRight
                  className={`size-3.5 shrink-0 text-icon transition-transform duration-150 ${on ? "rotate-90" : ""}`}
                  strokeWidth={1.75}
                  aria-hidden
                />
                <span className="fade-end">
                  <MathText text={t.term} />
                </span>
              </button>
              {on && (
                <div className="px-3 pt-1 pb-2.5 pl-7">
                  <p className="text-caption text-body">
                    <MathText text={t.meaning} />
                  </p>
                  {t.sentence_id && (
                    <button
                      type="button"
                      className="mt-1.5 text-caption text-accent underline-offset-2 hover:underline"
                      onClick={() => onTerm(t)}
                    >
                      Show in the PDF
                    </button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

const THUMB_W = 150;

function Thumb({
  pdf,
  n,
  current,
  onGo,
}: {
  pdf: PDFDocumentProxy;
  n: number;
  current: boolean;
  onGo: (page: number) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(false);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const seen = new IntersectionObserver(([entry]) => entry?.isIntersecting && setNear(true), {
      rootMargin: "400px",
    });
    seen.observe(el);
    return () => seen.disconnect();
  }, []);

  useEffect(() => {
    if (current) canvas.current?.scrollIntoView({ block: "nearest" });
  }, [current]);

  useEffect(() => {
    const el = canvas.current;
    if (!near || !el) return;
    let cancel = () => {};
    let alive = true;
    pdf
      .getPage(n)
      .then((page) => {
        if (!alive) return;
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({
          scale: (THUMB_W / base.width) * window.devicePixelRatio,
        });
        el.width = viewport.width;
        el.height = viewport.height;
        const task = page.render({ canvas: el, viewport });
        cancel = () => task.cancel();
        return task.promise;
      })
      .catch(() => {});
    return () => {
      alive = false;
      cancel();
    };
  }, [near, pdf, n]);

  return (
    <li>
      <button
        type="button"
        aria-label={`Page ${n}`}
        aria-current={current ? "page" : undefined}
        className="flex flex-col items-center gap-1 text-caption text-muted aria-[current]:text-ink"
        onClick={() => onGo(n)}
      >
        <canvas
          ref={canvas}
          className={`page-thumb rounded-xs bg-white outline ${current ? "outline-2 outline-accent" : "outline-line"}`}
          style={{ width: THUMB_W, minHeight: THUMB_W * 1.29 }}
        />
        {n}
      </button>
    </li>
  );
}

function Outline({
  doc,
  page,
  onGo,
}: {
  doc: DocModel | null;
  page: number;
  onGo: (page: number, y?: number) => void;
}) {
  const sections = doc?.sections ?? [];
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  if (!sections.length)
    return (
      <p className="p-4 text-caption text-muted">
        {doc
          ? "This paper has no sections to show."
          : "The outline is shown once the pages have been processed."}
      </p>
    );
  const at = sections.findLast((s) => s.page <= page)?.id;
  const level = (i: number) => sections[i]?.level ?? 1;
  const parents = sections.map((_, i) => {
    const up: number[] = [];
    let want = level(i);
    for (let j = i - 1; j >= 0 && want > 1; j--)
      if (level(j) < want) {
        up.unshift(j);
        want = level(j);
      }
    return up;
  });
  const hasKids = (i: number) => level(i + 1) > level(i) && i + 1 < sections.length;
  const here = sections.findIndex((s) => s.id === at);
  // Folded unless the reader opened it, or the page being read is inside it.
  const open = (i: number) => {
    const id = sections[i]?.id ?? "";
    return toggled[id] ?? (i === here || (parents[here] ?? []).includes(i));
  };
  return (
    <ul className="py-1.5">
      {sections.map((s, i) => {
        if (!parents[i]?.every(open)) return null;
        const kids = hasKids(i);
        const title = cleanSection(s.title);
        return (
          <li key={s.id} className="group/row flex items-center pr-1 hover:bg-hover">
            <button
              type="button"
              aria-current={s.id === at ? "true" : undefined}
              className="flex min-w-0 flex-1 items-baseline gap-1.5 py-1 text-left text-caption text-body group-hover/row:text-ink aria-[current]:font-medium aria-[current]:text-accent"
              style={{ paddingLeft: 12 + 12 * (level(i) - 1) }}
              onClick={() => onGo(s.page, s.y)}
            >
              {s.n && <span className="shrink-0 text-muted tabular-nums">{s.n}</span>}
              <span className="min-w-0">{title}</span>
            </button>
            {kids && (
              <IconButton
                icon={ChevronRight}
                size="sm"
                label={`${open(i) ? "Fold" : "Unfold"} ${title}`}
                aria-expanded={open(i)}
                className={`shrink-0 [&>svg]:transition-transform ${open(i) ? "[&>svg]:rotate-90" : ""}`}
                onClick={() => setToggled((t) => ({ ...t, [s.id]: !open(i) }))}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}
