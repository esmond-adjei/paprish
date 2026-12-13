"use client";

import {
  AlignLeft,
  BookOpen,
  Folder,
  FolderInput,
  Highlighter,
  Info,
  Network,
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
import { Toolbar } from "@/components/ui/Toolbar";
import { api, isBusy, needsMap } from "@/lib/api";
import { paperMeta } from "@/lib/describe";
import type { Annotation, PaperRecord } from "@/types/library";
import { PaperMenuItems } from "./PaperRow";
import { Progress } from "./Progress";
import { isReading } from "./parts";
import type { PaperActions } from "./usePaperActions";

type Key = "map" | "abstract" | "highlights" | "folders" | "details";

const RAIL: [Key, string, typeof Network][] = [
  ["map", "Map", Network],
  ["abstract", "Abstract", AlignLeft],
  ["highlights", "Highlights", Highlighter],
  ["folders", "Folders", Folder],
  ["details", "Details", Info],
];

const added = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const SOURCE: Record<PaperRecord["source"], string> = {
  upload: "Added as a PDF",
  arxiv: "arXiv",
  sample: "Sample paper",
  zotero: "Zotero",
};

function MapStatus({
  paper,
  actions,
  onOpen,
}: {
  paper: PaperRecord;
  actions: PaperActions;
  onOpen: () => void;
}) {
  if (isBusy(paper)) return <Progress paper={paper} />;
  if (paper.status === "failed")
    return (
      <div className="grid justify-items-start gap-3">
        <p className="text-ui text-body">
          {paper.error === "Stopped" ? "Stopped." : `Could not finish: ${paper.error}`}
        </p>
        <Button icon={RefreshCw} onClick={() => actions.retry(paper)}>
          Try again
        </Button>
      </div>
    );
  if (needsMap(paper))
    return (
      <Button icon={Sparkles} className="justify-self-start" onClick={() => actions.build(paper)}>
        Build map
      </Button>
    );
  if (paper.graph_version)
    return (
      <Button icon={Network} className="justify-self-start" onClick={onOpen}>
        Open map
      </Button>
    );
  return <p className="text-ui text-muted">This paper has no text to map.</p>;
}

/** What the library knows about one paper, in folding sections with a rail to jump between them. */
export function ItemPane({
  paper,
  actions,
  onOpen,
  onClose,
}: {
  paper: PaperRecord;
  actions: PaperActions;
  onOpen: () => void;
  onClose: () => void;
}) {
  const [open, setOpen] = useState<Record<Key, boolean>>({
    map: true,
    abstract: true,
    highlights: true,
    folders: true,
    details: true,
  });
  const [notes, setNotes] = useState<Annotation[] | null>(null);
  const [more, setMore] = useState(false);
  const [clipped, setClipped] = useState(false);
  const abstract = useRef<HTMLParagraphElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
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

  useEffect(() => {
    let alive = true;
    api.annotations(paper.id).then(
      (list) => alive && setNotes(list),
      () => alive && setNotes([]),
    );
    return () => {
      alive = false;
    };
  }, [paper.id]);

  const jump = (key: Key) => {
    setOpen({ ...open, [key]: true });
    requestAnimationFrame(() =>
      scroller.current
        ?.querySelector(`[data-section=${key}]`)
        ?.scrollIntoView({ behavior: "smooth" }),
    );
  };
  const section = (key: Key) => ({
    open: open[key],
    onOpenChange: (v: boolean) => setOpen({ ...open, [key]: v }),
  });

  return (
    <div data-presence="open" className="flex h-full min-h-0">
      <div ref={scroller} className="min-w-0 flex-1 overflow-y-auto">
        <div className="sticky top-0 z-10 grid gap-3 border-b border-line bg-page px-gutter py-4">
          <div className="grid gap-1">
            <h2 className="line-clamp-3 font-sans text-title font-medium text-ink">
              {paper.title}
            </h2>
            {reading && !meta ? (
              <p className="flex items-center gap-2 text-caption text-muted">
                <Spinner /> Looking up details
              </p>
            ) : (
              meta && <p className="text-caption text-muted">{meta}</p>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button variant="primary" icon={BookOpen} onClick={onOpen}>
              Open
            </Button>
            <Menu label="More actions">
              {(item) => <PaperMenuItems paper={paper} actions={actions} item={item} />}
            </Menu>
          </div>
        </div>
        <div className="py-2">
          <div data-section="map">
            <Section title="Map" {...section("map")}>
              <MapStatus paper={paper} actions={actions} onOpen={onOpen} />
            </Section>
          </div>
          {paper.abstract && (
            <div data-section="abstract">
              <Section title="Abstract" {...section("abstract")}>
                <p
                  ref={abstract}
                  className={`text-reading text-body ${more ? "" : "line-clamp-5"}`}
                >
                  {paper.abstract}
                </p>
                {(clipped || more) && (
                  <Button variant="ghost" className="-ml-3 mt-1" onClick={() => setMore(!more)}>
                    {more ? "Show less" : "Show more"}
                  </Button>
                )}
              </Section>
            </div>
          )}
          <div data-section="highlights">
            <Section
              title="Highlights"
              count={notes?.length || undefined}
              {...section("highlights")}
            >
              {notes === null ? (
                <Spinner label="Loading" />
              ) : notes.length ? (
                <ul className="grid gap-3">
                  {notes.map((n) => (
                    <li
                      key={n.id}
                      className="grid gap-1 border-l-2 pl-3"
                      style={{ borderColor: `var(--hl-${n.color ?? "yellow"}-edge)` }}
                    >
                      {n.quote && <p className="quote line-clamp-4 text-ui">{n.quote}</p>}
                      {n.comment && <p className="text-ui text-body">{n.comment}</p>}
                      <p className="text-caption text-muted">Page {n.page}</p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-ui text-muted">None yet.</p>
              )}
            </Section>
          </div>
          <div data-section="folders">
            <Section
              title="Folders"
              count={paper.collections?.length || undefined}
              actions={
                <IconButton
                  icon={FolderInput}
                  size="sm"
                  label="Move to folder"
                  onClick={() => actions.move(paper)}
                />
              }
              {...section("folders")}
            >
              {paper.collections?.length ? (
                <ul className="flex flex-wrap gap-1.5">
                  {paper.collections.map((c) => (
                    <li
                      key={c}
                      className="inline-flex h-control-sm items-center gap-1.5 rounded-sm border border-line-strong px-2 text-caption text-body"
                    >
                      <Folder className="size-3.5 text-icon" strokeWidth={1.75} aria-hidden />
                      {c}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-ui text-muted">In no folder.</p>
              )}
            </Section>
          </div>
          <div data-section="details">
            <Section title="Details" {...section("details")}>
              <dl className="grid grid-cols-[6rem_1fr] gap-x-3 gap-y-2 text-ui">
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
          </div>
        </div>
      </div>
      <div className="flex w-11 shrink-0 flex-col items-center border-l border-line py-2">
        <IconButton icon={X} label="Close details" onClick={onClose} />
        <hr className="my-2 w-5 border-line" />
        <Toolbar label="Jump to a section" orientation="vertical" className="items-center">
          {RAIL.filter(([key]) => key !== "abstract" || paper.abstract).map(
            ([key, label, icon]) => (
              <IconButton
                key={key}
                icon={icon}
                label={label}
                tooltipSide="right"
                onClick={() => jump(key)}
              />
            ),
          )}
        </Toolbar>
      </div>
    </div>
  );
}
