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
import { useEffect, useRef, useState } from "react";
import { MathText } from "@/components/MathText";
import { Button } from "@/components/ui/Button";
import { SearchField } from "@/components/ui/Field";
import { IconButton } from "@/components/ui/IconButton";
import { cleanSection } from "@/lib/describe";
import { QUOTE_MIME, type QuoteAttrs } from "@/stores/noteInbox";
import type { DocModel } from "@/types/docmodel";
import type { Term } from "@/types/library";
import { type Group, type Mark, OWN } from "./highlights";

export type Tab = "highlights" | "terms" | "pages" | "outline";
export const TABS: [Tab, string, typeof Highlighter][] = [
  ["highlights", "Highlights", Highlighter],
  ["terms", "Terms", BookA],
  ["pages", "Pages", GalleryVertical],
  ["outline", "Outline", ListTree],
];

export interface SidebarProps {
  tab: Tab;
  pdf: PDFDocumentProxy | null;
  doc: DocModel | null;
  page: number;
  marks: Mark[];
  mainOnly: boolean;
  onMainOnly: (on: boolean) => void;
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
  return (
    <div className="flex h-full flex-col" data-search-scope>
      <div className="flex h-control shrink-0 items-center gap-0.5 pr-1.5 pl-3">
        <h2 className="flex-1 text-caption font-medium text-muted">
          {TABS.find(([key]) => key === tab)?.[1]}
        </h2>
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
  onToggleGroup,
  active,
  onMark,
  onExport,
  quoteFor,
}: SidebarProps) {
  const own = groups.find((g) => g.key === OWN);
  return (
    <>
      <fieldset className="flex flex-wrap gap-1.5 border-b border-line p-3">
        <legend className="sr-only">Show or hide highlights</legend>
        {groups.map((g) => (
          <button
            key={g.key}
            type="button"
            aria-pressed={!hidden.has(g.key)}
            className={`flex items-center gap-1.5 border px-2 py-0.5 text-caption ${hidden.has(g.key) ? "border-line text-muted" : "border-line-strong bg-surface text-ink"}`}
            onClick={() => onToggleGroup(g.key)}
          >
            <span
              className="size-2 rounded-full"
              style={
                hidden.has(g.key)
                  ? { boxShadow: `inset 0 0 0 1px ${g.colour}` }
                  : { background: g.colour }
              }
            />
            {g.label}
            <span className="font-mono text-muted">{g.count}</span>
          </button>
        ))}
        <label className="flex w-full cursor-pointer items-center gap-2 pt-1 text-caption text-body">
          <input
            type="checkbox"
            className="size-4 cursor-pointer"
            checked={mainOnly}
            onChange={(e) => onMainOnly(e.target.checked)}
          />
          Main points only
        </label>
        {own && (
          <button
            type="button"
            className="ml-auto flex items-center gap-1.5 px-1 text-caption text-accent hover:underline"
            onClick={onExport}
          >
            <Download className="size-3.5" /> Save my notes
          </button>
        )}
      </fieldset>
      {marks.length === 0 && (
        <p className="p-4 text-ui text-muted">
          {groups.length
            ? "All highlights are hidden."
            : "Select text in the PDF to highlight it or write a note."}
        </p>
      )}
      <ul>
        {marks.map((m) => (
          <li key={m.key} className="border-b border-line">
            <button
              type="button"
              draggable={m.kind === "own"}
              onDragStart={(e) => {
                const quote = quoteFor(m);
                if (!quote) return;
                e.dataTransfer.setData(QUOTE_MIME, JSON.stringify(quote));
                e.dataTransfer.setData("text/plain", m.quote);
                e.dataTransfer.effectAllowed = "copy";
              }}
              aria-current={m.id === active ? "true" : undefined}
              className="flex w-full gap-2.5 px-3 py-2.5 text-left hover:bg-hover aria-[current]:bg-accent-pale"
              onClick={() => onMark(m)}
            >
              <span className="w-1 shrink-0" style={{ background: m.colour }} />
              <span className="min-w-0">
                {m.label && <span className="block text-ui text-ink">{m.label}</span>}
                <span className="quote fade-lines-2 text-caption">{m.quote}</span>
                <span className="text-caption text-muted">Page {m.page}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

function Terms({ doc, terms, findingTerms, onFindTerms, onTerm }: SidebarProps) {
  if (!terms?.length)
    return (
      <div className="p-4 text-ui text-muted">
        <p>
          {findingTerms
            ? "Finding the key terms. This can take a few minutes, and you can keep reading."
            : terms
              ? "No key terms were found."
              : "Key terms are underlined in the PDF, with their meaning when you point at one."}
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
  if (!sections.length)
    return (
      <p className="p-4 text-ui text-muted">
        {doc
          ? "No sections were found in this paper."
          : "The outline appears once the pages are read."}
      </p>
    );
  const at = sections.findLast((s) => s.page <= page)?.id;
  return (
    <ul className="py-2">
      {sections.map((s) => (
        <li key={s.id}>
          <button
            type="button"
            aria-current={s.id === at ? "true" : undefined}
            className="w-full py-1.5 pr-3 text-left text-ui text-body hover:bg-hover hover:text-ink aria-[current]:text-accent"
            style={{ paddingLeft: 12 + 14 * ((s.level ?? 1) - 1) }}
            onClick={() => onGo(s.page, s.y)}
          >
            {s.n && <span className="mr-2 font-mono text-caption text-muted">{s.n}</span>}
            {cleanSection(s.title)}
          </button>
        </li>
      ))}
    </ul>
  );
}
