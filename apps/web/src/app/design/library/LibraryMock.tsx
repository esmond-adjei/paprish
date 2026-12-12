"use client";

import {
  AlignLeft,
  BookOpen,
  ChevronRight,
  FileText,
  Folder,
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
  Upload,
} from "lucide-react";
import { type CSSProperties, type ReactNode, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { SearchField, TextField } from "@/components/ui/Field";
import { IconButton } from "@/components/ui/IconButton";
import { Loading, Progress, Skeleton } from "@/components/ui/Loading";
import { Section } from "@/components/ui/Section";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Toolbar } from "@/components/ui/Toolbar";
import {
  ABSTRACT,
  FOLDERS,
  HIGHLIGHTS,
  MAP_BADGE,
  type MockFolder,
  type MockPaper,
  PAPERS,
} from "../mock";
import { Preview } from "../Preview";

const ALL = "All papers";
const SKELETON_ROWS = [52, 69, 41, 58, 75, 47, 64, 44, 61];
const UNFILED = "Library";

type SectionKey = "map" | "abstract" | "highlights" | "folders" | "details";

const RAIL: [SectionKey, string, typeof Network][] = [
  ["map", "Map", Network],
  ["abstract", "Abstract", AlignLeft],
  ["highlights", "Highlights", Highlighter],
  ["folders", "Folders", Folder],
  ["details", "Details", Info],
];

function NavRow({
  icon: Icon,
  name,
  count,
  depth = 0,
  selected,
  onSelect,
  toggle,
}: {
  icon: typeof Folder;
  name: string;
  count: number;
  depth?: number;
  selected: boolean;
  onSelect: () => void;
  toggle?: ReactNode;
}) {
  return (
    <div className="flex items-center" style={{ paddingLeft: depth * 16 }}>
      <span className="flex w-6 shrink-0 justify-center">{toggle}</span>
      <button
        type="button"
        aria-current={selected ? "page" : undefined}
        onClick={onSelect}
        className="flex h-row min-w-0 flex-1 items-center gap-2 pr-3 pl-1 text-left text-ui text-body hover:bg-hover hover:text-ink aria-[current=page]:bg-selected aria-[current=page]:text-accent"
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
  onSelect,
}: {
  folders: MockFolder[];
  depth: number;
  current: string;
  onSelect: (name: string) => void;
}) {
  const [open, setOpen] = useState<Record<string, boolean>>({ MPHIL: true });
  return folders.map((f) => (
    <div key={f.name}>
      <NavRow
        icon={Folder}
        name={f.name}
        count={f.count}
        depth={depth}
        selected={current === f.name}
        onSelect={() => onSelect(f.name)}
        toggle={
          f.children && (
            <IconButton
              icon={ChevronRight}
              size="sm"
              label={`${open[f.name] ? "Close" : "Open"} ${f.name}`}
              aria-expanded={!!open[f.name]}
              onClick={() => setOpen({ ...open, [f.name]: !open[f.name] })}
              className={open[f.name] ? "[&>svg]:rotate-90" : ""}
            />
          )
        }
      />
      {f.children && open[f.name] && (
        <FolderTree folders={f.children} depth={depth + 1} current={current} onSelect={onSelect} />
      )}
    </div>
  ));
}

function MapCell({ paper }: { paper: MockPaper }) {
  const [tone, text] = MAP_BADGE[paper.map];
  return (
    <Badge tone={tone}>
      {text}
      {paper.progress !== undefined && (
        <span className="font-mono tabular-nums">{Math.round(paper.progress * 100)}%</span>
      )}
    </Badge>
  );
}

function MapStatus({ paper }: { paper: MockPaper }) {
  if (paper.map === "mapping") {
    return (
      <div className="grid gap-3">
        <Progress
          label="Building the map"
          value={paper.progress}
          stage="Checking claims against the text"
        />
        <p className="text-caption text-muted">
          You can keep reading; the map opens when it is ready.
        </p>
      </div>
    );
  }
  if (paper.map === "failed") {
    return (
      <div className="grid justify-items-start gap-3">
        <Badge tone="danger">Failed</Badge>
        <p className="text-ui text-body">The model stopped answering while reading section 4.</p>
        <Button size="sm" icon={Sparkles}>
          Try again
        </Button>
      </div>
    );
  }
  if (paper.map === "none") {
    return (
      <div className="grid justify-items-start gap-3">
        <p className="text-ui text-body">
          No map yet. Building one takes about three minutes on the local model.
        </p>
        <Button size="sm" icon={Sparkles}>
          Build map
        </Button>
      </div>
    );
  }
  return (
    <div className="grid justify-items-start gap-3">
      <p className="text-ui text-body">
        48 topics in six branches. 3 claims could not be found in the text.
      </p>
      <Button size="sm" icon={Network}>
        Open map
      </Button>
    </div>
  );
}

function ItemPane({ paper }: { paper: MockPaper }) {
  const [open, setOpen] = useState<Record<SectionKey, boolean>>({
    map: true,
    abstract: true,
    highlights: true,
    folders: true,
    details: false,
  });
  const [more, setMore] = useState(false);
  const jump = (key: SectionKey) => {
    setOpen({ ...open, [key]: true });
    requestAnimationFrame(() =>
      document.getElementById(`section-${key}`)?.scrollIntoView({ behavior: "smooth" }),
    );
  };
  const section = (key: SectionKey) => ({
    id: `section-${key}`,
    open: open[key],
    onOpenChange: (v: boolean) => setOpen({ ...open, [key]: v }),
  });

  return (
    <aside aria-label="Paper details" className="flex min-h-0 border-l border-line bg-page">
      <div className="min-w-0 flex-1 overflow-y-auto">
        <div className="sticky top-0 z-10 grid gap-3 border-b border-line bg-page px-gutter py-4">
          <div className="grid gap-1">
            <h2 className="line-clamp-3 font-sans text-title font-medium text-ink">
              {paper.title}
            </h2>
            <p className="text-caption text-muted">
              {paper.authors}, {paper.year}, {paper.venue}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="primary" icon={BookOpen}>
              Open
            </Button>
            <IconButton icon={MoreHorizontal} label="More actions" />
          </div>
        </div>
        <div className="py-2">
          <Section title="Map" {...section("map")}>
            <MapStatus paper={paper} />
          </Section>
          <Section title="Abstract" {...section("abstract")}>
            <p className={`text-reading text-body ${more ? "" : "line-clamp-5"}`}>{ABSTRACT}</p>
            <Button variant="ghost" size="sm" className="-ml-2 mt-1" onClick={() => setMore(!more)}>
              {more ? "Show less" : "Show more"}
            </Button>
          </Section>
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
          <Section
            title="Folders"
            count={paper.folder ? 1 : 0}
            actions={<IconButton icon={FolderPlus} size="sm" label="Add to a folder" />}
            {...section("folders")}
          >
            {paper.folder ? (
              <span className="inline-flex h-control-sm items-center gap-1.5 border border-line-strong px-2 text-caption text-body">
                <Folder className="size-3.5 text-icon" strokeWidth={1.75} aria-hidden />
                {paper.folder}
              </span>
            ) : (
              <p className="text-ui text-muted">In the library, not in a folder.</p>
            )}
          </Section>
          <Section title="Details" {...section("details")}>
            <dl className="grid grid-cols-[6rem_1fr] gap-x-3 gap-y-2 text-ui">
              <dt className="text-muted">Pages</dt>
              <dd className="text-ink">{paper.pages}</dd>
              <dt className="text-muted">Added</dt>
              <dd className="text-ink">{paper.added}</dd>
              <dt className="text-muted">Venue</dt>
              <dd className="text-ink">{paper.venue}</dd>
              <dt className="text-muted">Source</dt>
              <dd className="text-ink">PDF upload</dd>
            </dl>
          </Section>
        </div>
      </div>
      <Toolbar
        label="Jump to a section"
        orientation="vertical"
        className="w-11 shrink-0 items-center border-l border-line py-2"
      >
        {RAIL.map(([key, label, icon]) => (
          <IconButton key={key} icon={icon} label={label} onClick={() => jump(key)} />
        ))}
      </Toolbar>
    </aside>
  );
}

function ItemPaneLoading() {
  return (
    <aside aria-label="Paper details" className="border-l border-line bg-page px-gutter py-4">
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
    </aside>
  );
}

function AddPapers() {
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
            <Button variant="ghost" icon={Upload} className="justify-start">
              Upload PDFs
            </Button>
            <Button variant="ghost" icon={Library} className="justify-start">
              Import from Zotero
            </Button>
          </div>
          <p className="text-caption text-muted">You can also drop PDFs anywhere on the page.</p>
        </div>
      </div>
    </>
  );
}

export function LibraryMock() {
  const [loading, setLoading] = useState(false);
  const [folder, setFolder] = useState(ALL);
  const [selected, setSelected] = useState("p1");
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [layout, setLayout] = useState<"list" | "table">("table");

  const papers = PAPERS.filter((p) =>
    folder === ALL ? true : folder === UNFILED ? p.folder === null : p.folder === folder,
  );
  const paper = PAPERS.find((p) => p.id === selected) ?? PAPERS[0];
  const unmapped = papers.filter((p) => p.map === "none").length;
  const choose = (id: string, on: boolean) => {
    const next = new Set(chosen);
    if (on) next.add(id);
    else next.delete(id);
    setChosen(next);
  };

  return (
    <Preview
      extra={
        <Checkbox
          checked={loading}
          onChange={(e) => setLoading(e.target.checked)}
          className="text-caption"
        >
          Show loading
        </Checkbox>
      }
    >
      <div className="flex h-full flex-col">
        <header className="flex h-14 shrink-0 items-center gap-4 border-b border-line bg-page px-gutter">
          <span className="w-48 font-mono text-reading text-ink">paprish</span>
          <SearchField
            label="Search your library"
            shortcut="Ctrl K"
            className="mx-auto w-full max-w-lg"
          />
          <AddPapers />
          <IconButton icon={Settings} label="Settings" size="lg" />
        </header>

        <div className="grid min-h-0 flex-1 grid-cols-[15rem_minmax(0,1fr)_23rem]">
          <nav aria-label="Library" className="flex min-h-0 flex-col bg-page py-2 pr-2">
            <div className="grid gap-px">
              <NavRow
                icon={Library}
                name={ALL}
                count={21}
                selected={folder === ALL}
                onSelect={() => setFolder(ALL)}
              />
              <NavRow
                icon={Inbox}
                name={UNFILED}
                count={4}
                selected={folder === UNFILED}
                onSelect={() => setFolder(UNFILED)}
              />
            </div>
            <div className="mt-4 flex h-control items-center justify-between pr-1 pl-gutter">
              <span className="eyebrow">Folders</span>
              <IconButton icon={FolderPlus} label="New folder" size="sm" />
            </div>
            <div className="grid gap-px">
              <FolderTree folders={FOLDERS} depth={0} current={folder} onSelect={setFolder} />
            </div>
            <p className="mt-auto px-gutter pt-4 text-caption text-muted">
              Drop PDFs anywhere to add them.
            </p>
          </nav>

          <main className="flex min-h-0 min-w-0 flex-col border-l border-line bg-surface">
            <div className="flex h-14 shrink-0 items-center gap-3 px-gutter">
              <h1 className="font-sans text-title font-medium text-ink">{folder}</h1>
              <span className="font-mono text-caption text-muted">{papers.length}</span>
              <div className="ml-auto">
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
            </div>

            {chosen.size > 0 ? (
              <Toolbar
                label="Chosen papers"
                className="h-control-lg shrink-0 gap-2 bg-selected px-gutter"
              >
                <span className="mr-2 text-ui text-ink">{chosen.size} chosen</span>
                <Button size="sm" icon={Sparkles}>
                  Build maps
                </Button>
                <Button size="sm" icon={Folder}>
                  Move to folder
                </Button>
                <Button size="sm" variant="danger">
                  Delete
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="ml-auto"
                  onClick={() => setChosen(new Set())}
                >
                  Clear
                </Button>
              </Toolbar>
            ) : (
              unmapped > 0 && (
                <div className="flex h-control-lg shrink-0 items-center gap-2 bg-subtle px-gutter text-caption text-body">
                  {unmapped} {unmapped === 1 ? "paper has" : "papers have"} no map yet.
                  <Button size="sm" variant="ghost" icon={Sparkles}>
                    Build all
                  </Button>
                </div>
              )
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
                        <Checkbox
                          aria-label="Choose all"
                          checked={chosen.size === papers.length}
                          onChange={(e) =>
                            setChosen(
                              e.target.checked ? new Set(papers.map((p) => p.id)) : new Set(),
                            )
                          }
                        />
                      </th>
                      <th className="font-normal">Title</th>
                      <th className="w-36 font-normal">Authors</th>
                      <th className="w-16 font-normal">Year</th>
                      <th className="w-36 font-normal">Map</th>
                      <th className="w-24 font-normal">Added</th>
                      <th className="w-10" />
                    </tr>
                  </thead>
                  <tbody>
                    {papers.map((p) => {
                      const on = p.id === selected;
                      return (
                        <tr
                          key={p.id}
                          data-on={on || undefined}
                          onClick={() => setSelected(p.id)}
                          className="group h-row border-b border-line hover:bg-hover data-on:bg-selected"
                        >
                          <td className="pl-2">
                            <Checkbox
                              aria-label={`Choose ${p.title}`}
                              checked={chosen.has(p.id)}
                              onChange={(e) => choose(p.id, e.target.checked)}
                              onClick={(e) => e.stopPropagation()}
                            />
                          </td>
                          <td className="pr-3">
                            <button
                              type="button"
                              onClick={() => setSelected(p.id)}
                              className="flex h-row w-full min-w-0 items-center gap-2 text-left text-ink"
                            >
                              <FileText
                                className="size-4 shrink-0 text-icon"
                                strokeWidth={1.75}
                                aria-hidden
                              />
                              <span className="truncate">{p.title}</span>
                            </button>
                          </td>
                          <td className="truncate pr-3 text-body">{p.authors}</td>
                          <td className="font-mono text-caption text-muted tabular-nums">
                            {p.year}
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

          {loading ? <ItemPaneLoading /> : paper && <ItemPane key={paper.id} paper={paper} />}
        </div>
      </div>
    </Preview>
  );
}
