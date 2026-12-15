"use client";

import {
  AlignLeft,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  FileText,
  Info,
  Network,
  Pencil,
  RefreshCw,
  Sparkles,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Menu } from "@/components/Menu";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Spinner } from "@/components/ui/Loading";
import { Section } from "@/components/ui/Section";
import { api, isBusy, needsMap } from "@/lib/api";
import { paperMeta } from "@/lib/describe";
import type { PaperRecord } from "@/types/library";
import { PaperMenuItems } from "./PaperRow";
import { Progress } from "./Progress";
import { isReading } from "./parts";
import type { PaperActions } from "./usePaperActions";

type Key = "abstract" | "details" | "preview";

type Show = "pdf" | "map";

const added = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const SOURCE: Record<PaperRecord["source"], string> = {
  upload: "Added as a PDF",
  arxiv: "arXiv",
  sample: "Sample paper",
  zotero: "Zotero",
};

/** The map's next step, beside Open: build it, open it, or try again. */
function MapAction({
  paper,
  actions,
  onOpen,
}: {
  paper: PaperRecord;
  actions: PaperActions;
  onOpen: (show: Show) => void;
}) {
  if (isBusy(paper)) return null;
  if (paper.status === "failed")
    return (
      <Button icon={RefreshCw} onClick={() => actions.retry(paper)}>
        Try again
      </Button>
    );
  if (needsMap(paper))
    return (
      <Button icon={Sparkles} onClick={() => actions.build(paper)}>
        Build map
      </Button>
    );
  if (paper.graph_version)
    return (
      <Button icon={Network} onClick={() => onOpen("map")}>
        Open map
      </Button>
    );
  return null;
}

/** The title, renamed in place from a pencil that shows on hover, or by a double click. */
function Title({ title, onSave }: { title: string; onSave: (title: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title);
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!editing) return;
    input.current?.focus();
    input.current?.select();
  }, [editing]);
  const edit = () => {
    setDraft(title);
    setEditing(true);
  };
  const finish = (save: boolean) => {
    setEditing(false);
    const next = draft.trim();
    if (save && next && next !== title) onSave(next);
  };

  if (editing)
    return (
      <textarea
        ref={input}
        aria-label="Title"
        value={draft}
        maxLength={500}
        rows={1}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => finish(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            finish(true);
          } else if (e.key === "Escape") {
            e.stopPropagation();
            finish(false);
          }
        }}
        className="-mx-1.5 -my-0.5 block w-[calc(100%+0.75rem)] resize-none rounded-sm border border-accent bg-surface px-1.25 py-px font-sans text-title font-medium text-ink outline-none [field-sizing:content]"
      />
    );
  return (
    <div className="group/title flex min-w-0 items-start gap-1">
      <h2
        className="fade-lines-3 min-w-0 font-sans text-title font-medium text-ink"
        onDoubleClick={edit}
      >
        {title}
      </h2>
      <IconButton
        icon={Pencil}
        label="Rename"
        size="sm"
        className="opacity-0 group-hover/title:opacity-100 focus-visible:opacity-100"
        onClick={edit}
      />
    </div>
  );
}

/** What the library knows about one paper: its details first, then the abstract. */
export function ItemPane({
  paper,
  actions,
  onOpen,
  onClose,
}: {
  paper: PaperRecord;
  actions: PaperActions;
  /** Opens the paper on its PDF or its map. */
  onOpen: (show: Show) => void;
  onClose: () => void;
}) {
  const [open, setOpen] = useState<Record<Key, boolean>>({
    abstract: true,
    details: true,
    preview: true,
  });
  const [more, setMore] = useState(false);
  const [clipped, setClipped] = useState(false);
  const abstract = useRef<HTMLParagraphElement>(null);
  const reading = isReading(paper);
  const meta = paperMeta(paper);

  // biome-ignore lint/correctness/useExhaustiveDependencies: measure again when the text changes
  useEffect(() => {
    const el = abstract.current;
    if (!el || more) return;
    const measure = () => setClipped(el.scrollHeight > el.clientHeight + 1);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [paper.abstract, more]);

  const section = (key: Key) => ({
    open: open[key],
    onOpenChange: (v: boolean) => setOpen({ ...open, [key]: v }),
  });

  return (
    <div data-presence="open" className="h-full min-h-0 overflow-y-auto">
      <div className="sticky top-0 z-10 grid gap-3 border-b border-line bg-page py-3 pr-2 pl-gutter">
        <div className="flex items-start gap-1">
          <div className="grid min-w-0 flex-1 gap-1 pt-1">
            <Title title={paper.title} onSave={(t) => actions.retitle(paper, t)} />
            {reading && !meta ? (
              <p className="flex items-center gap-2 text-caption text-muted">
                <Spinner /> Looking up details
              </p>
            ) : (
              meta && <p className="text-caption text-muted">{meta}</p>
            )}
          </div>
          <Menu label="More actions">
            {(item) => <PaperMenuItems paper={paper} actions={actions} item={item} inPane />}
          </Menu>
          <IconButton icon={X} label="Close details" onClick={onClose} />
        </div>
        <div className="flex flex-wrap items-center gap-2 pr-2">
          <Button variant="primary" icon={BookOpen} onClick={() => onOpen("pdf")}>
            Open
          </Button>
          <MapAction paper={paper} actions={actions} onOpen={onOpen} />
        </div>
        {isBusy(paper) && (
          <div className="pr-2">
            <Progress paper={paper} />
          </div>
        )}
        {paper.status === "failed" && (
          <p className="pr-2 text-caption text-body">
            {paper.error === "Stopped" ? "Stopped." : `Could not finish: ${paper.error}`}
          </p>
        )}
      </div>
      <div className="py-2">
        <Section title="Details" icon={Info} {...section("details")}>
          <dl className="grid grid-cols-[5rem_1fr] gap-x-3 gap-y-2 text-ui [&>dt]:text-right">
            {(paper.authors?.length ?? 0) > 0 && (
              <>
                <dt className="text-muted">Authors</dt>
                <dd className="text-ink">{paper.authors?.join(", ")}</dd>
              </>
            )}
            {paper.year && (
              <>
                <dt className="text-muted">Year</dt>
                <dd className="text-ink">{paper.year}</dd>
              </>
            )}
            {paper.venue && (
              <>
                <dt className="text-muted">Venue</dt>
                <dd className="text-ink">{paper.venue}</dd>
              </>
            )}
            {paper.page_count && (
              <>
                <dt className="text-muted">Pages</dt>
                <dd className="text-ink">{paper.page_count}</dd>
              </>
            )}
            <dt className="text-muted">Source</dt>
            <dd className="text-ink">
              {paper.arxiv_id ? (
                <a
                  href={`https://arxiv.org/abs/${paper.arxiv_id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-accent underline underline-offset-2"
                >
                  arXiv {paper.arxiv_id}
                </a>
              ) : (
                SOURCE[paper.source]
              )}
            </dd>
            {paper.doi && (
              <>
                <dt className="text-muted">DOI</dt>
                <dd className="min-w-0 break-all">
                  <a
                    href={`https://doi.org/${paper.doi}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-accent underline underline-offset-2"
                  >
                    {paper.doi}
                  </a>
                </dd>
              </>
            )}
            <dt className="text-muted">Added</dt>
            <dd className="text-ink">{added.format(new Date(paper.created_at))}</dd>
          </dl>
        </Section>
        {paper.abstract && (
          <Section title="Abstract" icon={AlignLeft} {...section("abstract")}>
            <p ref={abstract} className={`text-reading text-body ${more ? "" : "fade-lines-5"}`}>
              {paper.abstract}
            </p>
            {(clipped || more) && (
              <Button variant="ghost" className="-ml-3 mt-1" onClick={() => setMore(!more)}>
                {more ? "Show less" : "Show more"}
              </Button>
            )}
          </Section>
        )}
        {paper.has_pdf && (
          <Section title="Preview" icon={FileText} {...section("preview")}>
            <Preview paper={paper} />
          </Section>
        )}
      </div>
    </div>
  );
}

/** The PDF's pages one at a time, drawn by the server and turned with the arrows. */
function Preview({ paper }: { paper: PaperRecord }) {
  const [page, setPage] = useState(1);
  const [failed, setFailed] = useState(false);
  const last = paper.page_count ?? 1;
  // The next page is fetched ahead, so an arrow swaps the picture in place.
  useEffect(() => {
    if (page < last) new Image().src = api.pageUrl(paper.id, page + 1);
  }, [paper.id, page, last]);
  if (failed) return <p className="text-caption text-muted">The preview could not be drawn.</p>;
  return (
    <figure className="group/preview relative overflow-hidden rounded-sm border border-line bg-white">
      {/* One image whose source changes, never a new one: an empty image would collapse the column and lose its scroll. */}
      {/* biome-ignore lint/performance/noImgElement: a page drawn by our own server, not a static asset */}
      <img
        src={api.pageUrl(paper.id, page)}
        alt={`Page ${page} of ${paper.title}`}
        className="page-preview block w-full"
        onError={() => setFailed(true)}
      />
      {last > 1 && (
        <figcaption className="absolute inset-x-0 bottom-2 flex items-center justify-center gap-1 opacity-0 transition-opacity group-focus-within/preview:opacity-100 group-hover/preview:opacity-100">
          <span className="flex items-center gap-1 rounded-md bg-surface/90 p-0.5 shadow-overlay">
            <IconButton
              icon={ArrowLeft}
              size="sm"
              label="Previous page"
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
            />
            <span className="px-1 font-mono text-caption text-body tabular-nums">
              {page} / {last}
            </span>
            <IconButton
              icon={ArrowRight}
              size="sm"
              label="Next page"
              disabled={page >= last}
              onClick={() => setPage(page + 1)}
            />
          </span>
        </figcaption>
      )}
    </figure>
  );
}
