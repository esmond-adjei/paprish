"use client";

import {
  AlignLeft,
  BookOpen,
  ChevronRight,
  FileDown,
  FileText,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Highlighter,
  Inbox,
  Info,
  Library,
  Link2,
  List,
  MoreHorizontal,
  Network,
  Plus,
  Settings,
  Sparkles,
  Table,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  type CSSProperties,
  type DragEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { SearchField, TextField } from "@/components/ui/Field";
import { IconButton } from "@/components/ui/IconButton";
import { Loading, Progress, Skeleton, Spinner } from "@/components/ui/Loading";
import { Pane } from "@/components/ui/Pane";
import { Presence } from "@/components/ui/Presence";
import { Section } from "@/components/ui/Section";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Toolbar } from "@/components/ui/Toolbar";
import {
  ABSTRACT,
  FOLDERS,
  FOUND,
  HIGHLIGHTS,
  MAP_BADGE,
  type MockFolder,
  type MockPaper,
  PAPERS,
} from "../mock";

const ALL = "All papers";
const UNFILED = "Library";
const SKELETON_ROWS = [52, 69, 41, 58, 75, 47, 64, 44, 61];

type SectionKey = "map" | "abstract" | "highlights" | "folders" | "details";

const RAIL: [SectionKey, string, typeof Network][] = [
  ["map", "Map", Network],
  ["abstract", "Abstract", AlignLeft],
  ["highlights", "Highlights", Highlighter],
  ["folders", "Folders", Folder],
  ["details", "Details", Info],
];

const hasFiles = (e: DragEvent) => e.dataTransfer.types.includes("Files");
const dragCount = (e: DragEvent) =>
  [...e.dataTransfer.items].filter((i) => i.kind === "file").length;
const fileTitle = (name: string) => name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ");

function inside(folder: string, papers: MockPaper[], tree: MockFolder[] = FOLDERS): number {
  const node = (function find(list: MockFolder[]): MockFolder | undefined {
    for (const f of list) {
      if (f.name === folder) return f;
      const hit = f.children && find(f.children);
      if (hit) return hit;
    }
  })(tree);
  const names = new Set<string>();
  const walk = (f: MockFolder) => {
    names.add(f.name);
    f.children?.forEach(walk);
  };
  if (node) walk(node);
  return papers.filter((p) => p.folder && names.has(p.folder)).length;
}

function NavRow({
  icon: Icon,
  name,
  count,
  depth = 0,
  selected,
  onSelect,
  toggle,
  onFiles,
}: {
  icon: typeof Folder;
  name: string;
  count: number;
  depth?: number;
  selected: boolean;
  onSelect: () => void;
  toggle?: ReactNode;
  onFiles?: (files: File[]) => void;
}) {
  const [over, setOver] = useState(false);
  const drop = onFiles && {
    onDragOver: (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      setOver(true);
    },
    onDragLeave: () => setOver(false),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setOver(false);
      onFiles([...e.dataTransfer.files]);
    },
  };
  return (
    <div className="flex items-center" style={{ paddingLeft: depth * 16 }} {...drop}>
      <span className="flex w-6 shrink-0 justify-center">{toggle}</span>
      <button
        type="button"
        aria-current={selected ? "page" : undefined}
        onClick={onSelect}
        className={`flex h-row min-w-0 flex-1 items-center gap-2 pr-3 pl-1 text-left text-ui text-body hover:bg-hover hover:text-ink aria-[current=page]:bg-selected aria-[current=page]:text-accent ${
          over ? "bg-selected text-accent outline-2 outline-accent -outline-offset-2" : ""
        }`}
      >
        <Icon className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
        <span className="min-w-0 flex-1 truncate">{name}</span>
        <span className="font-mono text-caption text-muted tabular-nums">{count}</span>
      </button>
    </div>
  );
}

function FolderTree({
  folders,
  depth,
  current,
  papers,
  onSelect,
  onFiles,
}: {
  folders: MockFolder[];
  depth: number;
  current: string;
  papers: MockPaper[];
  onSelect: (name: string) => void;
  onFiles: (files: File[], folder: string) => void;
}) {
  const [open, setOpen] = useState<Record<string, boolean>>({ MPHIL: true });
  return folders.map((f) => (
    <div key={f.name}>
      <NavRow
        icon={f.children && open[f.name] ? FolderOpen : Folder}
        name={f.name}
        count={inside(f.name, papers)}
        depth={depth}
        selected={current === f.name}
        onSelect={() => onSelect(f.name)}
        onFiles={(files) => onFiles(files, f.name)}
        toggle={
          f.children && (
            <IconButton
              icon={ChevronRight}
              size="sm"
              label={`${open[f.name] ? "Close" : "Open"} ${f.name}`}
              aria-expanded={!!open[f.name]}
              onClick={() => setOpen({ ...open, [f.name]: !open[f.name] })}
              className={`[&>svg]:transition-transform [&>svg]:duration-150 ${open[f.name] ? "[&>svg]:rotate-90" : ""}`}
            />
          )
        }
      />
      {f.children && (
        <div
          data-open={!!open[f.name]}
          className="overflow-hidden transition-[height,visibility] transition-discrete duration-200 ease-(--ease) data-[open=false]:invisible data-[open=false]:h-0"
        >
          <FolderTree
            folders={f.children}
            depth={depth + 1}
            current={current}
            papers={papers}
            onSelect={onSelect}
            onFiles={onFiles}
          />
        </div>
      )}
    </div>
  ));
}

/** The paper icon becomes a checkbox under the pointer, and every row shows checkboxes once one is ticked. */
function Pick({
  paper,
  selecting,
  checked,
  onChange,
}: {
  paper: MockPaper;
  selecting: boolean;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  const show = selecting ? "" : "opacity-0 group-hover/pick:opacity-100 focus-visible:opacity-100";
  return (
    <label className="group/pick relative inline-flex size-control-sm cursor-pointer items-center justify-center">
      <input
        type="checkbox"
        aria-label={`Choose ${paper.title}`}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className={`size-4 cursor-pointer accent-(--accent) transition-opacity duration-150 ${show}`}
      />
      {!selecting && (
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-icon transition-opacity duration-150 group-hover/pick:opacity-0 group-has-focus-visible/pick:opacity-0">
          {paper.reading ? (
            <Spinner />
          ) : (
            <FileText className="size-4" strokeWidth={1.75} aria-hidden />
          )}
        </span>
      )}
    </label>
  );
}

function MapCell({ paper }: { paper: MockPaper }) {
  const badge = MAP_BADGE[paper.map];
  if (!badge) return null;
  return (
    <Badge tone={badge[0]}>
      {badge[1]}
      {paper.progress !== undefined && (
        <span className="font-mono tabular-nums">{Math.round(paper.progress * 100)}%</span>
      )}
    </Badge>
  );
}

function MapStatus({ paper }: { paper: MockPaper }) {
  if (paper.map === "mapping") {
    return (
      <Progress
        label="Building the map"
        value={paper.progress}
        stage="Checking claims against the text"
      />
    );
  }
  if (paper.map === "failed") {
    return (
      <div className="grid justify-items-start gap-3">
        <Badge tone="danger">Failed</Badge>
        <p className="text-ui text-body">The model stopped answering while reading section 4.</p>
        <Button icon={Sparkles}>Try again</Button>
      </div>
    );
  }
  if (paper.map === "none") {
    return (
      <Button icon={Sparkles} className="justify-self-start">
        Build map
      </Button>
    );
  }
  return (
    <div className="grid justify-items-start gap-3">
      <p className="text-ui text-body">
        48 topics in six branches. 3 claims could not be found in the text.
      </p>
      <Button icon={Network}>Open map</Button>
    </div>
  );
}

function ItemPane({ paper, onOpen }: { paper: MockPaper; onOpen: () => void }) {
  const [open, setOpen] = useState<Record<SectionKey, boolean>>({
    map: true,
    abstract: true,
    highlights: true,
    folders: true,
    details: false,
  });
  const [more, setMore] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const jump = (key: SectionKey) => {
    setOpen({ ...open, [key]: true });
    requestAnimationFrame(() =>
      scroller.current
        ?.querySelector(`[data-section=${key}]`)
        ?.scrollIntoView({ behavior: "smooth" }),
    );
  };
  const section = (key: SectionKey) => ({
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
            {paper.reading ? (
              <p className="flex items-center gap-2 text-caption text-muted">
                <Spinner /> Looking up details
              </p>
            ) : (
              <p className="text-caption text-muted">
                {paper.authors}, {paper.year}, {paper.venue}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button variant="primary" icon={BookOpen} onClick={onOpen}>
              Open
            </Button>
            <IconButton icon={MoreHorizontal} label="More actions" />
          </div>
        </div>
        <div className="py-2">
          <div data-section="map">
            <Section title="Map" {...section("map")}>
              <MapStatus paper={paper} />
            </Section>
          </div>
          <div data-section="abstract">
            <Section title="Abstract" {...section("abstract")}>
              <p className={`text-reading text-body ${more ? "" : "line-clamp-5"}`}>{ABSTRACT}</p>
              <Button variant="ghost" className="-ml-3 mt-1" onClick={() => setMore(!more)}>
                {more ? "Show less" : "Show more"}
              </Button>
            </Section>
          </div>
          <div data-section="highlights">
            <Section
              title="Highlights"
              count={HIGHLIGHTS.length}
              actions={<IconButton icon={Plus} size="sm" label="Add a note" />}
              {...section("highlights")}
            >
              <ul className="grid gap-3">
                {HIGHLIGHTS.map((h) => (
                  <li
                    key={h.text}
                    className="grid gap-1 border-l-2 pl-3"
                    style={{ borderColor: `var(--b-${h.colour}-line)` }}
                  >
                    <p className="quote text-ui">{h.text}</p>
                    <p className="text-caption text-muted">
                      Page {h.page}, {h.kind.toLowerCase()}
                      {h.own ? ", yours" : ""}
                    </p>
                  </li>
                ))}
              </ul>
            </Section>
          </div>
          <div data-section="folders">
            <Section
              title="Folders"
              count={paper.folder ? 1 : 0}
              actions={<IconButton icon={FolderPlus} size="sm" label="Add to a folder" />}
              {...section("folders")}
            >
              {paper.folder && (
                <span className="inline-flex h-control-sm items-center gap-1.5 border border-line-strong px-2 text-caption text-body">
                  <Folder className="size-3.5 text-icon" strokeWidth={1.75} aria-hidden />
                  {paper.folder}
                </span>
              )}
            </Section>
          </div>
          <div data-section="details">
            <Section title="Details" {...section("details")}>
              <dl className="grid grid-cols-[6rem_1fr] gap-x-3 gap-y-2 text-ui">
                <dt className="text-muted">Pages</dt>
                <dd className="text-ink">{paper.pages}</dd>
                <dt className="text-muted">Added</dt>
                <dd className="text-ink">{paper.added}</dd>
                <dt className="text-muted">Venue</dt>
                <dd className="text-ink">{paper.venue}</dd>
              </dl>
            </Section>
          </div>
        </div>
      </div>
      <Toolbar
        label="Jump to a section"
        orientation="vertical"
        className="w-11 shrink-0 items-center border-l border-line py-2"
      >
        {RAIL.map(([key, label, icon]) => (
          <IconButton
            key={key}
            icon={icon}
            label={label}
            tooltipSide="right"
            onClick={() => jump(key)}
          />
        ))}
      </Toolbar>
    </div>
  );
}

function ItemPaneLoading() {
  return (
    <div className="px-gutter py-4">
      <Loading label="Loading the paper">
        <div className="grid gap-3">
          <Skeleton className="h-5 w-11/12" />
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="h-3 w-1/2" />
          <Skeleton className="mt-2 h-control w-24" />
          <Skeleton className="mt-6 h-3 w-1/4" />
          <Skeleton className="h-16 w-full" />
        </div>
      </Loading>
    </div>
  );
}

function AddPapers({ onFiles }: { onFiles: (files: File[]) => void }) {
  const picker = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button
        variant="primary"
        icon={Plus}
        popoverTarget="add-papers"
        className="tooltip-anchor"
        style={{ "--anchor": "--add-papers" } as CSSProperties}
      >
        Add papers
      </Button>
      <div
        id="add-papers"
        popover="auto"
        style={{ "--anchor": "--add-papers" } as CSSProperties}
        className="anchored w-80 border border-line-strong bg-surface p-4 text-body"
      >
        <div className="grid gap-4">
          <form className="flex items-end gap-2" onSubmit={(e) => e.preventDefault()}>
            <TextField label="arXiv link or id" placeholder="2401.01234" className="flex-1" />
            <Button type="submit" icon={Link2}>
              Add
            </Button>
          </form>
          <div className="grid gap-1 border-t border-line pt-3">
            <Button
              variant="ghost"
              icon={Upload}
              className="justify-start"
              onClick={() => picker.current?.click()}
            >
              Upload PDFs
            </Button>
            <Button variant="ghost" icon={Library} className="justify-start">
              Import from Zotero
            </Button>
          </div>
        </div>
        <input
          ref={picker}
          type="file"
          accept="application/pdf"
          multiple
          hidden
          onChange={(e) => onFiles([...(e.target.files ?? [])])}
        />
      </div>
    </>
  );
}

export function LibraryView({
  slot,
  active,
  loading,
  onOpen,
}: {
  slot: HTMLElement | null;
  active: boolean;
  loading: boolean;
  onOpen: (paper: MockPaper) => void;
}) {
  const [papers, setPapers] = useState<MockPaper[]>(PAPERS);
  const [folder, setFolder] = useState(ALL);
  const [selected, setSelected] = useState("p1");
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [layout, setLayout] = useState<"list" | "table">("table");
  const [navWidth, setNavWidth] = useState(240);
  const [itemWidth, setItemWidth] = useState(368);
  const [dragging, setDragging] = useState(0);
  const depth = useRef(0);

  const shown = papers.filter((p) =>
    folder === ALL ? true : folder === UNFILED ? p.folder === null : inside(folder, [p]) > 0,
  );
  const paper = papers.find((p) => p.id === selected) ?? papers[0];
  const unmapped = shown.filter((p) => p.map === "none" && !p.reading).length;
  const selecting = chosen.size > 0;
  const choose = (id: string, on: boolean) => {
    const next = new Set(chosen);
    if (on) next.add(id);
    else next.delete(id);
    setChosen(next);
  };

  const add = (files: File[], into: string | null) => {
    const pdfs = files.filter((f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name));
    if (!pdfs.length) return;
    const stamp = Date.now();
    const rows: MockPaper[] = pdfs.map((f, i) => ({
      id: `drop-${stamp}-${i}`,
      title: fileTitle(f.name),
      authors: "",
      year: 0,
      venue: "",
      pages: 0,
      added: "Just now",
      map: "none",
      folder: into,
      reading: true,
    }));
    setPapers((all) => [...rows, ...all]);
    setSelected(rows[0]?.id ?? selected);
    rows.forEach((row, i) => {
      window.setTimeout(
        () => {
          const meta = FOUND[i % FOUND.length];
          setPapers((all) =>
            all.map((p) => (p.id === row.id ? { ...p, ...meta, reading: false } : p)),
          );
        },
        1200 + i * 500,
      );
    });
  };
  const target = folder === ALL || folder === UNFILED ? null : folder;

  const drop = {
    onDragEnter: (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth.current += 1;
      setDragging(dragCount(e) || 1);
    },
    onDragOver: (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    },
    onDragLeave: () => {
      depth.current = Math.max(0, depth.current - 1);
      if (!depth.current) setDragging(0);
    },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      depth.current = 0;
      setDragging(0);
      add([...e.dataTransfer.files], target);
    },
  };
  const dropIntoFolder = (files: File[], name: string) => {
    depth.current = 0;
    setDragging(0);
    add(files, name || null);
  };

  useEffect(() => {
    if (!active || !selecting) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setChosen(new Set());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, selecting]);

  return (
    <div className="relative flex h-full min-h-0" {...drop}>
      {active &&
        slot &&
        createPortal(
          <>
            <AddPapers onFiles={(files) => add(files, target)} />
            <IconButton icon={Settings} label="Settings" />
          </>,
          slot,
        )}

      <Pane label="folders" width={navWidth} onWidth={setNavWidth} min={180} max={360} edge="right">
        <nav
          aria-label="Library"
          className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-page py-2 pr-2"
        >
          <div className="grid gap-px">
            <NavRow
              icon={Library}
              name={ALL}
              count={papers.length}
              selected={folder === ALL}
              onSelect={() => setFolder(ALL)}
              onFiles={(files) => dropIntoFolder(files, "")}
            />
            <NavRow
              icon={Inbox}
              name={UNFILED}
              count={papers.filter((p) => !p.folder).length}
              selected={folder === UNFILED}
              onSelect={() => setFolder(UNFILED)}
              onFiles={(files) => dropIntoFolder(files, "")}
            />
          </div>
          <div className="mt-4 flex h-control items-center justify-between pr-1 pl-gutter">
            <span className="eyebrow">Folders</span>
            <IconButton icon={FolderPlus} label="New folder" size="sm" />
          </div>
          <div className="grid gap-px">
            <FolderTree
              folders={FOLDERS}
              depth={0}
              current={folder}
              papers={papers}
              onSelect={setFolder}
              onFiles={dropIntoFolder}
            />
          </div>
        </nav>
      </Pane>

      <main className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface">
        <div className="flex h-14 shrink-0 items-center gap-3 px-gutter">
          <h1 className="font-sans text-title font-medium text-ink">{folder}</h1>
          <span className="font-mono text-caption text-muted">{shown.length}</span>
          <SearchField
            label="Search these papers"
            shortcut="Ctrl K"
            className="ml-auto w-full max-w-xs"
          />
          <SegmentedControl
            label="Layout"
            size="sm"
            value={layout}
            onChange={setLayout}
            options={[
              { value: "list", label: "List", icon: List },
              { value: "table", label: "Table", icon: Table },
            ]}
          />
        </div>

        {(selecting || unmapped > 0) && (
          <div className="relative h-control-lg shrink-0">
            <Presence show={selecting} className="absolute inset-0">
              <Toolbar label="Chosen papers" className="h-full gap-1 bg-selected px-gutter">
                <span className="mr-2 text-ui text-ink">{chosen.size} chosen</span>
                <IconButton icon={Sparkles} label="Build maps" size="sm" />
                <IconButton icon={FolderInput} label="Move to a folder" size="sm" />
                <IconButton icon={FileDown} label="Export" size="sm" />
                <IconButton icon={Trash2} label="Delete" size="sm" danger />
                <IconButton
                  icon={X}
                  label="Clear the choice"
                  shortcut="Esc"
                  size="sm"
                  className="ml-auto"
                  onClick={() => setChosen(new Set())}
                />
              </Toolbar>
            </Presence>
            <Presence show={!selecting && unmapped > 0} className="absolute inset-0">
              <div className="flex h-full items-center gap-2 bg-subtle px-gutter text-caption text-body">
                {unmapped} {unmapped === 1 ? "paper has" : "papers have"} no map yet.
                <IconButton icon={Sparkles} label="Build all maps" size="sm" />
              </div>
            </Presence>
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-auto">
          {loading ? (
            <Loading label="Loading your library">
              <div className="grid">
                {SKELETON_ROWS.map((w) => (
                  <div
                    key={w}
                    className="flex h-row items-center gap-4 border-b border-line px-gutter"
                  >
                    <Skeleton className="size-4" />
                    <Skeleton className="h-3" style={{ width: `${w}%` }} />
                    <Skeleton className="ml-auto h-3 w-20" />
                    <Skeleton className="h-3 w-16" />
                  </div>
                ))}
              </div>
            </Loading>
          ) : (
            <table className="w-full table-fixed border-collapse text-ui">
              <thead className="sticky top-0 z-10 bg-surface text-caption text-muted">
                <tr className="h-control border-b border-line text-left">
                  <th className="w-10 pl-2 font-normal">
                    {selecting && (
                      <Checkbox
                        aria-label="Choose all"
                        checked={chosen.size === shown.length}
                        onChange={(e) =>
                          setChosen(e.target.checked ? new Set(shown.map((p) => p.id)) : new Set())
                        }
                      />
                    )}
                  </th>
                  <th className="font-normal">Title</th>
                  <th className="w-36 font-normal">Authors</th>
                  <th className="w-16 font-normal">Year</th>
                  <th className="w-32 font-normal">Map</th>
                  <th className="w-24 font-normal">Added</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody>
                {shown.map((p) => {
                  const on = p.id === selected;
                  return (
                    <tr
                      key={p.id}
                      data-on={on || undefined}
                      data-presence="open"
                      onClick={(e) => {
                        if (!(e.target as Element).closest("label")) setSelected(p.id);
                      }}
                      onDoubleClick={() => onOpen(p)}
                      className="group h-row border-b border-line hover:bg-hover data-on:bg-selected"
                    >
                      <td className="pl-2">
                        <Pick
                          paper={p}
                          selecting={selecting}
                          checked={chosen.has(p.id)}
                          onChange={(v) => choose(p.id, v)}
                        />
                      </td>
                      <td className="pr-3">
                        <button
                          type="button"
                          onClick={() => setSelected(p.id)}
                          onKeyDown={(e) => e.key === "Enter" && onOpen(p)}
                          className={`flex h-row w-full min-w-0 items-center text-left ${p.reading ? "text-muted" : "text-ink"}`}
                        >
                          <span className="truncate">{p.title}</span>
                        </button>
                      </td>
                      <td className="truncate pr-3 text-body">
                        {p.reading ? <Skeleton className="h-3 w-20" /> : p.authors}
                      </td>
                      <td className="font-mono text-caption text-muted tabular-nums">
                        {p.year || ""}
                      </td>
                      <td>
                        <MapCell paper={p} />
                      </td>
                      <td className="text-caption text-muted">{p.added}</td>
                      <td>
                        <IconButton
                          icon={MoreHorizontal}
                          size="sm"
                          label={`Actions for ${p.title}`}
                          className="opacity-0 group-hover:opacity-100 group-data-on:opacity-100 focus-visible:opacity-100"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </main>

      <Pane
        label="paper details"
        width={itemWidth}
        onWidth={setItemWidth}
        min={300}
        max={560}
        edge="left"
      >
        <aside aria-label="Paper details" className="h-full min-h-0 bg-page">
          {loading ? (
            <ItemPaneLoading />
          ) : (
            paper && <ItemPane key={paper.id} paper={paper} onOpen={() => onOpen(paper)} />
          )}
        </aside>
      </Pane>

      <Presence show={dragging > 0} className="pointer-events-none absolute inset-2 z-20">
        <div className="grid size-full place-items-center border-2 border-dashed border-accent bg-page/85">
          <div className="grid justify-items-center gap-2 text-center">
            <FileDown className="size-6 text-accent" strokeWidth={1.5} aria-hidden />
            <p className="text-title text-ink">
              Drop to add {dragging} {dragging === 1 ? "PDF" : "PDFs"}
            </p>
            <p className="text-ui text-muted">{target ? `Into ${target}` : "Into your library"}</p>
          </div>
        </div>
      </Presence>
    </div>
  );
}
