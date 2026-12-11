"use client";

import {
  FileUp,
  Map as MapIcon,
  Pencil,
  RefreshCw,
  Search,
  Settings,
  Square,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type DragEvent, type FormEvent, useRef, useState } from "react";
import { api, explain, isBusy, needsMap } from "@/lib/api";
import { paperMeta } from "@/lib/describe";
import { usePoll } from "@/lib/usePoll";
import type { PaperRecord } from "@/types/library";
import { button, field, primaryButton } from "@/ui/Dialog";
import { Menu } from "@/ui/Menu";
import { iconButton, ThemeButton } from "@/ui/TopBar";
import { useTheme } from "@/ui/useTheme";
import { Progress } from "./Progress";
import { type PaperActions, usePaperActions } from "./usePaperActions";

const matches = (p: PaperRecord, query: string) => {
  const text = [
    p.title,
    ...(p.authors ?? []),
    p.venue,
    p.year,
    p.arxiv_id,
    ...(p.tags ?? []),
    ...(p.collections ?? []),
  ]
    .join(" ")
    .toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
};

export function LibraryPage() {
  useTheme();
  const router = useRouter();
  const papers = usePoll(api.papers, (list) => (list === null || list.some(isBusy) ? 1500 : 10000));
  const actions = usePaperActions(papers.refresh);
  const [link, setLink] = useState("");
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [collection, setCollection] = useState("");
  const files = useRef<HTMLInputElement>(null);

  const toggle = (id: string) =>
    setChosen((was) => {
      const next = new Set(was);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const buildChosen = async (ids: string[]) => {
    setProblem(null);
    try {
      await api.buildMaps(ids);
      setChosen(new Set());
      papers.refresh();
    } catch (err) {
      setProblem(explain(err));
    }
  };

  const addLink = async (e: FormEvent) => {
    e.preventDefault();
    if (!link.trim() || adding) return;
    setAdding(true);
    setProblem(null);
    try {
      const { paper } = await api.addArxiv(link.trim());
      router.push(`/p/${paper.id}`);
    } catch (err) {
      setProblem(
        (err as { status?: number }).status === 422
          ? "That is not an arXiv link. Paste one like arxiv.org/abs/1706.03762, or add the PDF instead."
          : explain(err),
      );
      setAdding(false);
    }
  };

  const addFiles = async (list: FileList | null) => {
    const chosen = [...(list ?? [])];
    if (!chosen.length || adding) return;
    setAdding(true);
    setProblem(null);
    const failed: string[] = [];
    let only: string | null = null;
    for (const file of chosen) {
      try {
        const { paper } = await api.upload(file);
        only = chosen.length === 1 ? paper.id : null;
      } catch (err) {
        failed.push(`${file.name}: ${explain(err)}`);
      }
    }
    if (only) return router.push(`/p/${only}`);
    setProblem(failed.length ? failed.join(" ") : null);
    setAdding(false);
    papers.refresh();
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    addFiles(e.dataTransfer.files);
  };

  const all = papers.data ?? [];
  const collectionNames = [...new Set(all.flatMap((p) => p.collections ?? []))].sort();
  const inCollection = collection
    ? all.filter((p) =>
        (p.collections ?? []).some((c) => c === collection || c.startsWith(`${collection} / `)),
      )
    : all;
  const shown = query.trim() ? inCollection.filter((p) => matches(p, query.trim())) : inCollection;
  const notice = papers.error ? explain(papers.error) : (problem ?? actions.error);
  const unmapped = shown.filter(needsMap);
  const picked = unmapped.filter((p) => chosen.has(p.id)).map((p) => p.id);

  return (
    <main
      className="min-h-dvh"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={onDrop}
    >
      <header className="flex h-14 items-center border-b border-line px-5">
        <span className="flex-1 font-mono text-[15px] text-ink">paprish</span>
        <Link href="/settings" className={iconButton} aria-label="Settings" title="Settings">
          <Settings className="size-[18px]" strokeWidth={1.75} />
        </Link>
        <ThemeButton />
      </header>

      <div className="mx-auto max-w-4xl px-5 py-12">
        <h1 className="text-[26px] leading-tight">Add a paper</h1>
        <form onSubmit={addLink} className="mt-5 flex flex-wrap gap-2">
          <input
            className={`${field} h-11 min-w-64 flex-1 text-[15px]`}
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder="Paste an arXiv link or id"
            aria-label="arXiv link or id"
            autoComplete="off"
            spellCheck={false}
          />
          <button
            type="submit"
            className={`${primaryButton} h-11 px-5`}
            disabled={adding || !link.trim()}
          >
            {adding ? "Adding" : "Read"}
          </button>
          <button
            type="button"
            className={`${button} h-11 px-5`}
            disabled={adding}
            onClick={() => files.current?.click()}
          >
            <FileUp className="size-4" strokeWidth={1.75} />
            Add PDFs
          </button>
          <input
            ref={files}
            type="file"
            accept="application/pdf,.pdf"
            multiple
            hidden
            data-testid="file"
            onChange={(e) => {
              addFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </form>
        <p className="mt-2.5 text-[14px] text-muted">
          You can also drop PDFs anywhere on this page, or{" "}
          <Link href="/settings#zotero" className="text-accent underline underline-offset-2">
            import from Zotero
          </Link>
          . Start reading at once, and build a map when you want one.
        </p>
        {notice && (
          <p
            role="alert"
            className="mt-4 border border-line-strong bg-surface px-4 py-3 text-[14px] text-ink"
          >
            {notice}
          </p>
        )}

        <div className="mt-12 flex items-center justify-between gap-4">
          <h2 className="eyebrow">Your papers</h2>
          <div className="flex items-center gap-2">
            {collectionNames.length > 0 && (
              <select
                className="h-9 border border-line bg-surface px-2 text-[14px] text-ink"
                aria-label="Collection"
                value={collection}
                onChange={(e) => setCollection(e.target.value)}
              >
                <option value="">All papers</option>
                {collectionNames.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            )}
            {all.length > 1 && (
              <label className="flex h-9 w-64 items-center gap-2 border border-line bg-surface px-3 focus-within:border-accent">
                <Search className="size-4 text-icon" strokeWidth={1.75} />
                <input
                  type="search"
                  className="w-full bg-transparent text-[14px] text-ink outline-none placeholder:text-muted"
                  placeholder="Find a paper"
                  aria-label="Find a paper"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
            )}
          </div>
        </div>
        {unmapped.length > 0 && (
          <div
            className="mt-3 flex min-h-9 flex-wrap items-center gap-3 text-[14px] text-muted"
            data-testid="build-bar"
          >
            {picked.length ? (
              <>
                <span className="text-ink">
                  {picked.length} {picked.length === 1 ? "paper" : "papers"} chosen
                </span>
                <button
                  type="button"
                  className={`${primaryButton} h-8 px-3`}
                  onClick={() => buildChosen(picked)}
                >
                  <MapIcon className="size-4" strokeWidth={1.75} />
                  Build {picked.length === 1 ? "its map" : `${picked.length} maps`}
                </button>
                <button
                  type="button"
                  className={`${button} h-8 px-3`}
                  onClick={() => setChosen(new Set())}
                >
                  Clear
                </button>
                <span>Maps are built one after another.</span>
              </>
            ) : (
              <>
                <span>
                  {unmapped.length} {unmapped.length === 1 ? "paper has" : "papers have"} no map
                  yet.
                </span>
                <button
                  type="button"
                  className="text-accent underline underline-offset-2"
                  onClick={() => setChosen(new Set(unmapped.map((p) => p.id)))}
                >
                  Choose all of them
                </button>
              </>
            )}
          </div>
        )}
        {papers.data === null ? (
          <p className="mt-5 text-[14px] text-muted">
            {papers.error ? "" : "Opening your library"}
          </p>
        ) : shown.length ? (
          <ul className="mt-3 divide-y divide-line border-y border-line" data-testid="papers">
            {shown.map((p) => (
              <PaperRow
                key={p.id}
                paper={p}
                actions={actions}
                chosen={chosen.has(p.id)}
                onChoose={needsMap(p) ? () => toggle(p.id) : undefined}
              />
            ))}
          </ul>
        ) : (
          <p className="mt-5 text-[14px] text-muted">
            {all.length ? "No paper matches." : "Nothing here yet. Add your first paper above."}
          </p>
        )}
      </div>
      {dragging && (
        <div className="pointer-events-none fixed inset-3 z-50 grid place-items-center border-2 border-dashed border-accent bg-accent-pale/90 text-[18px] text-accent">
          Drop PDFs to add them
        </div>
      )}
      {actions.dialog}
    </main>
  );
}

function PaperRow({
  paper,
  actions,
  chosen,
  onChoose,
}: {
  paper: PaperRecord;
  actions: PaperActions;
  chosen: boolean;
  onChoose?: () => void;
}) {
  const meta = [
    paperMeta(paper),
    paper.page_count ? `${paper.page_count} ${paper.page_count === 1 ? "page" : "pages"}` : null,
    paper.collections?.length ? paper.collections.join(", ") : null,
    needsMap(paper) ? "No map yet" : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <li className="flex items-start gap-3 py-4">
      <span className="grid h-6 w-5 shrink-0 place-items-center">
        {onChoose && (
          <input
            type="checkbox"
            className="size-4 accent-[var(--accent)]"
            checked={chosen}
            onChange={onChoose}
            aria-label={`Choose ${paper.title} for a map`}
          />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <Link
          href={`/p/${paper.id}`}
          className="block truncate text-[16px] font-medium text-ink no-underline hover:text-accent"
          title={paper.title}
        >
          {paper.title}
        </Link>
        {meta && <p className="truncate text-[13px] text-muted">{meta}</p>}
        {isBusy(paper) && (
          <div className="mt-2.5 max-w-md">
            <Progress paper={paper} />
          </div>
        )}
        {paper.status === "failed" && (
          <p className="mt-1.5 text-[13px] text-ink">
            {paper.error === "Stopped" ? "Stopped." : `Could not finish: ${paper.error}`}{" "}
            <button
              type="button"
              className="text-accent underline underline-offset-2"
              onClick={() => actions.retry(paper)}
            >
              Try again
            </button>
          </p>
        )}
      </div>
      <Menu label={`Actions for ${paper.title}`}>
        {(item) => <PaperMenuItems paper={paper} actions={actions} item={item} />}
      </Menu>
    </li>
  );
}

export function PaperMenuItems({
  paper,
  actions,
  item,
}: {
  paper: PaperRecord;
  actions: PaperActions;
  item: string;
}) {
  const icon = "size-4 text-icon";
  return (
    <>
      <button type="button" className={item} onClick={() => actions.rename(paper)}>
        <Pencil className={icon} /> Rename
      </button>
      {paper.job_id ? (
        <button type="button" className={item} onClick={() => actions.stop(paper)}>
          <Square className={icon} /> Stop
        </button>
      ) : paper.source === "sample" || !paper.has_document ? null : paper.graph_version ? (
        <button type="button" className={item} onClick={() => actions.build(paper)}>
          <RefreshCw className={icon} /> Build a new map
        </button>
      ) : (
        <button type="button" className={item} onClick={() => actions.build(paper)}>
          <MapIcon className={icon} /> Build the map
        </button>
      )}
      <button type="button" className={item} onClick={() => actions.remove(paper)}>
        <Trash2 className={icon} /> Delete
      </button>
    </>
  );
}
