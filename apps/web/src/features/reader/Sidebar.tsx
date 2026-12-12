"use client";

import { Download } from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useRef, useState } from "react";
import { button } from "@/components/Dialog";
import type { DocModel } from "@/types/docmodel";
import type { Term } from "@/types/library";
import { type Group, type Mark, OWN } from "./highlights";

export type Tab = "highlights" | "terms" | "pages" | "outline";
const TABS: [Tab, string][] = [
  ["highlights", "Highlights"],
  ["terms", "Terms"],
  ["pages", "Pages"],
  ["outline", "Outline"],
];

export interface SidebarProps {
  tab: Tab;
  onTab: (tab: Tab) => void;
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
  /** Null until the terms have been looked for. */
  terms: Term[] | null;
  underline: boolean;
  onUnderline: (on: boolean) => void;
  findingTerms: boolean;
  onFindTerms: () => void;
  onTerm: (term: Term) => void;
}

export function Sidebar(props: SidebarProps) {
  const { tab, onTab, pdf, doc, page, onGo } = props;
  return (
    <div className="flex h-full flex-col">
      <div role="tablist" aria-label="Reader panels" className="flex border-b border-line">
        {TABS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={`flex-1 border-b-2 py-2 text-[13px] ${tab === key ? "border-accent text-ink" : "border-transparent text-muted hover:text-ink"}`}
            onClick={() => onTab(key)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto" role="tabpanel">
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
            className={`flex items-center gap-1.5 border px-2 py-0.5 text-[13px] ${hidden.has(g.key) ? "border-line text-muted" : "border-line-strong bg-surface text-ink"}`}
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
        <label className="flex w-full cursor-pointer items-center gap-2 pt-1 text-[13px] text-body">
          <input
            type="checkbox"
            className="size-4 accent-[var(--accent)]"
            checked={mainOnly}
            onChange={(e) => onMainOnly(e.target.checked)}
          />
          Main points only
        </label>
        {own && (
          <button
            type="button"
            className="ml-auto flex items-center gap-1.5 px-1 text-[13px] text-accent hover:underline"
            onClick={onExport}
          >
            <Download className="size-3.5" /> Save my notes
          </button>
        )}
      </fieldset>
      {marks.length === 0 && (
        <p className="p-4 text-[14px] text-muted">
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
              aria-current={m.id === active ? "true" : undefined}
              className="flex w-full gap-2.5 px-3 py-2.5 text-left hover:bg-hover aria-[current]:bg-accent-pale"
              onClick={() => onMark(m)}
            >
              <span className="w-1 shrink-0" style={{ background: m.colour }} />
              <span className="min-w-0">
                {m.label && <span className="block text-[14px] text-ink">{m.label}</span>}
                <span className="quote line-clamp-2 text-[13px]">{m.quote}</span>
                <span className="text-[13px] text-muted">Page {m.page}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

function Terms({
  doc,
  terms,
  underline,
  onUnderline,
  findingTerms,
  onFindTerms,
  onTerm,
}: SidebarProps) {
  if (!terms?.length)
    return (
      <div className="p-4 text-[14px] text-muted">
        <p>
          {findingTerms
            ? "Finding the key terms. This can take a few minutes, and you can keep reading."
            : terms
              ? "No key terms were found."
              : "Key terms are underlined in the PDF, with their meaning when you point at one."}
        </p>
        <button
          type="button"
          className={`${button} mt-4`}
          disabled={findingTerms || !doc}
          onClick={onFindTerms}
        >
          Find key terms
        </button>
      </div>
    );
  const sorted = [...terms].sort((a, b) => a.term.localeCompare(b.term));
  return (
    <>
      <label className="flex cursor-pointer items-center gap-2 border-b border-line p-3 text-[13px] text-body">
        <input
          type="checkbox"
          className="size-4 accent-[var(--accent)]"
          checked={underline}
          onChange={(e) => onUnderline(e.target.checked)}
        />
        Underline in the PDF
      </label>
      <ul>
        {sorted.map((t) => (
          <li key={t.term} className="border-b border-line">
            <button
              type="button"
              disabled={!t.sentence_id}
              className="w-full px-3 py-2.5 text-left enabled:hover:bg-hover"
              onClick={() => onTerm(t)}
            >
              <span className="block text-[14px] font-medium text-ink">{t.term}</span>
              <span className="block text-[13px] text-body">{t.meaning}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="p-3">
        <button
          type="button"
          className="text-[13px] text-accent underline-offset-2 hover:underline disabled:text-muted"
          disabled={findingTerms}
          onClick={onFindTerms}
        >
          {findingTerms ? "Finding the terms again" : "Find the terms again"}
        </button>
      </div>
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
        className="flex flex-col items-center gap-1 text-[13px] text-muted aria-[current]:text-ink"
        onClick={() => onGo(n)}
      >
        <canvas
          ref={canvas}
          className={`bg-white outline ${current ? "outline-2 outline-accent" : "outline-line-strong"}`}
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
      <p className="p-4 text-[14px] text-muted">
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
            className="w-full py-1.5 pr-3 text-left text-[14px] text-body hover:bg-hover hover:text-ink aria-[current]:text-accent"
            style={{ paddingLeft: 12 + 14 * ((s.level ?? 1) - 1) }}
            onClick={() => onGo(s.page, s.y)}
          >
            {s.n && <span className="mr-2 font-mono text-[13px] text-muted">{s.n}</span>}
            {s.title}
          </button>
        </li>
      ))}
    </ul>
  );
}
