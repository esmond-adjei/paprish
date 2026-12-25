"use client";

import {
  FileDown,
  Folder,
  FolderInput,
  Inbox,
  LayoutGrid,
  Library,
  List,
  Plus,
  Sparkles,
  Table,
  Trash2,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import {
  type DragEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTabActive } from "@/components/TabActions";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { SearchField } from "@/components/ui/Field";
import { IconButton } from "@/components/ui/IconButton";
import { Delayed, Loading, Skeleton } from "@/components/ui/Loading";
import { Pane, useStoredWidth } from "@/components/ui/Pane";
import { Presence } from "@/components/ui/Presence";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Toolbar } from "@/components/ui/Toolbar";
import { usePoll } from "@/hooks/usePoll";
import { api, explain, explainRetrying, isBusy, needsMap } from "@/lib/api";
import { useFiling } from "@/stores/filing";
import { useJump } from "@/stores/jump";
import { useNoteInbox } from "@/stores/noteInbox";
import { useTrash } from "@/stores/trash";
import type { PaperRecord } from "@/types/library";
import { AddPapers } from "./AddPapers";
import { DuplicatesView } from "./DuplicatesView";
import { Folders } from "./Folders";
import {
  ALL,
  DAILY,
  DUPLICATES,
  followed,
  inFolder,
  isView,
  movedTo,
  NOTES,
  SEP,
  TRASH,
  UNFILED,
} from "./folderPaths";
import { ItemPane } from "./ItemPane";
import { NotesView } from "./NotesView";
import { PaperGallery } from "./PaperGallery";
import { PaperMenuItems, PaperRow } from "./PaperRow";
import { nextSorting, PaperTable, type Sorting, sortPapers } from "./PaperTable";
import { SortMenu } from "./SortMenu";
import { TrashView } from "./TrashView";
import { useAside } from "./useAside";
import { usePaperActions } from "./usePaperActions";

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

type Listing = "list" | "table" | "gallery";
const LISTINGS: Listing[] = ["list", "table", "gallery"];
const FOLDER_KEY = "paprish.folder";
const LISTING_KEY = "paprish.listing";
const SORT_KEY = "paprish.sort";
const PENDING = "pending:";
const SKELETON_ROWS = [52, 69, 41, 58, 75, 47, 64, 44];

const withParents = (paths: string[]) =>
  [
    ...new Set(
      paths.flatMap((p) => p.split(SEP).map((_, i, parts) => parts.slice(0, i + 1).join(SEP))),
    ),
  ].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));

const isPdf = (f: File) => f.type === "application/pdf" || /\.pdf$/i.test(f.name);
const hasFiles = (e: DragEvent) => e.dataTransfer.types.includes("Files");
const fileTitle = (name: string) => name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ");

/** A row shown the moment a PDF is dropped, until the server has the paper. */
const placeholder = (file: File, i: number, into: string | null): PaperRecord => {
  const now = new Date().toISOString();
  return {
    id: `${PENDING}${Date.now()}-${i}`,
    title: fileTitle(file.name),
    source: "upload",
    status: "fetching",
    collections: into ? [into] : [],
    has_document: false,
    created_at: now,
    updated_at: now,
  };
};

export function LibraryPage({ daily }: { daily: ReactNode }) {
  const router = useRouter();
  const active = useTabActive();
  // Behind a paper tab nobody sees it move, and the status bar watches the work meanwhile.
  const papers = usePoll(api.papers, (list) =>
    list === null || (active && list.some(isBusy)) ? 1500 : 10000,
  );
  const actions = usePaperActions(papers.refresh);
  const { refresh } = papers;
  // Kept alive behind paper tabs, so fetch again on coming back: papers may have arrived meanwhile.
  useEffect(() => {
    if (active) refresh();
  }, [active, refresh]);
  const [query, setQuery] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [selected, setSelected] = useState<string | null>(null);
  const [folder, setFolderState] = useState(ALL);
  const [kept, setKept] = useState<string[]>([]);
  const filed = useFiling((s) => s.tick);
  useEffect(() => {
    if (!filed) return;
    refresh();
    api.folders().then(setKept, () => {});
  }, [filed, refresh]);
  const [listing, setListingState] = useState<Listing>("table");
  const [sorting, setSortingState] = useState<Sorting>({ sort: "added", desc: true });
  const [pending, setPending] = useState<PaperRecord[]>([]);
  const [dragging, setDragging] = useState(0);
  const [adding, setAdding] = useState(false);
  const [navWidth, setNavWidth] = useStoredWidth("library.nav", 240);
  const [itemWidth, setItemWidth] = useStoredWidth("library.item", 368);
  const depth = useRef(0);
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.title = "Paprish";
    setFolderState(localStorage.getItem(FOLDER_KEY) ?? ALL);
    const stored = localStorage.getItem(LISTING_KEY) as Listing | null;
    setListingState(stored && LISTINGS.includes(stored) ? stored : "table");
    try {
      // The table kept its own sort before every view shared one.
      const raw = localStorage.getItem(SORT_KEY) ?? localStorage.getItem("paprish.table");
      const { sort, desc } = raw ? JSON.parse(raw) : {};
      if (sort) setSortingState({ sort, desc: Boolean(desc) });
    } catch {}
    api.folders().then(setKept, () => {});
  }, []);
  const setFolder = useCallback((f: string) => {
    setFolderState(f);
    setChosen(new Set());
    localStorage.setItem(FOLDER_KEY, f);
  }, []);
  const setSorting = (next: Sorting) => {
    setSortingState(next);
    localStorage.setItem(SORT_KEY, JSON.stringify(next));
  };
  const setListing = (l: Listing) => {
    setListingState(l);
    localStorage.setItem(LISTING_KEY, l);
  };

  const aside = useAside(papers.data);
  const hidden = useTrash((s) => s.hidden);
  useEffect(() => {
    if (papers.data) useTrash.getState().settle(new Set(papers.data.map((p) => p.id)));
  }, [papers.data]);
  const all = useMemo(
    () => (papers.data ?? []).filter((p) => !hidden.has(p.id)),
    [papers.data, hidden],
  );
  useEffect(() => {
    if (!papers.data) return;
    const ids = new Set(papers.data.map((p) => p.id));
    const kept = new Set(all.map((p) => p.id));
    setChosen((was) =>
      [...was].every((id) => kept.has(id)) ? was : new Set([...was].filter((id) => kept.has(id))),
    );
    setPending((was) => (was.some((p) => ids.has(p.id)) ? was.filter((p) => !ids.has(p.id)) : was));
  }, [papers.data, all]);

  const realFolder = folder !== ALL && folder !== UNFILED && !isView(folder) ? folder : null;
  const open = (p: PaperRecord, show?: "pdf" | "map") => {
    if (!p.id.startsWith(PENDING)) router.push(`/p/${p.id}${show ? `?show=${show}` : ""}`);
  };

  const dropPaper = async (id: string, target: string | null) => {
    const p = all.find((x) => x.id === id);
    if (!p) return;
    const next = movedTo(p, target, folder);
    if (next.join("\n") === (p.collections ?? []).join("\n")) return;
    setProblem(null);
    try {
      await api.move(id, next);
      papers.refresh();
    } catch (err) {
      setProblem(explain(err));
    }
  };

  /** Files a new paper in the folder, keeping any it is already in: adding one again returns the same paper. */
  const fileInto = async (paper: PaperRecord, into: string | null): Promise<PaperRecord> => {
    const was = paper.collections ?? [];
    if (!into || was.includes(into)) return paper;
    const collections = [...was, into];
    await api.move(paper.id, collections);
    return { ...paper, collections };
  };

  const addFiles = async (files: File[], into: string | null) => {
    const pdfs = files.filter(isPdf);
    if (!pdfs.length) return;
    setProblem(null);
    const rows = pdfs.map((f, i) => placeholder(f, i, into));
    setPending((was) => [...rows, ...was]);
    const failed: string[] = [];
    let first: string | null = null;
    for (const [i, file] of pdfs.entries()) {
      const row = rows[i]?.id;
      try {
        const real = await fileInto((await api.upload(file)).paper, into);
        first ??= real.id;
        setPending((was) => was.map((p) => (p.id === row ? real : p)));
        papers.refresh();
      } catch (err) {
        failed.push(`${file.name}: ${explain(err)}`);
        setPending((was) => was.filter((p) => p.id !== row));
      }
    }
    if (first) setSelected(first);
    if (failed.length) setProblem(failed.join(" "));
  };

  const added = async (paper: PaperRecord) => {
    await fileInto(paper, realFolder);
    papers.refresh();
    setSelected(paper.id);
  };

  const buildMaps = async (ids: string[]) => {
    setProblem(null);
    try {
      await api.buildMaps(ids);
      papers.refresh();
    } catch (err) {
      setProblem(explain(err));
    }
  };

  const folders = withParents([...kept, ...all.flatMap((p) => p.collections ?? [])]);
  const known = folder === ALL || folder === UNFILED || isView(folder) || folders.includes(folder);
  const arriving = pending.filter((p) => !all.some((a) => a.id === p.id));
  const here = inFolder([...arriving, ...all], known ? folder : ALL);
  const shown = sortPapers(
    query.trim() ? here.filter((p) => matches(p, query.trim())) : here,
    sorting,
  );
  const notice = papers.error ? explainRetrying(papers.error) : (problem ?? actions.error);
  const unmapped = shown.filter(needsMap);
  // Only papers of the open folder, so nothing out of sight is moved or deleted.
  const picked = here.filter((p) => chosen.has(p.id));
  const ticked = new Set(picked.map((p) => p.id));
  const selecting = picked.length > 0;
  const paper = shown.find((p) => p.id === selected && !p.id.startsWith(PENDING));
  const title =
    folder === UNFILED
      ? "No folder"
      : realFolder && known
        ? (realFolder.split(SEP).at(-1) ?? realFolder)
        : "All papers";
  const TitleIcon = folder === UNFILED ? Inbox : realFolder && known ? Folder : Library;

  const toggle = (id: string) =>
    setChosen((was) => {
      const next = new Set(was);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !selecting) return;
      // An open list closes on this same press.
      if (!document.querySelector("[popover=auto]:popover-open")) setChosen(new Set());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selecting, active]);

  const drop = {
    onDragEnter: (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth.current += 1;
      setDragging([...e.dataTransfer.items].filter((i) => i.kind === "file").length || 1);
    },
    onDragOver: (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    },
    onDragLeave: (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth.current = Math.max(0, depth.current - 1);
      if (!depth.current) setDragging(0);
    },
    onDrop: (e: DragEvent) => {
      depth.current = 0;
      setDragging(0);
      if (!hasFiles(e)) return;
      e.preventDefault();
      void addFiles([...e.dataTransfer.files], realFolder);
    },
  };
  const menu = (p: PaperRecord, item: string) =>
    p.id.startsWith(PENDING) ? null : <PaperMenuItems paper={p} actions={actions} item={item} />;

  return (
    <div className="relative flex h-full min-h-0" {...drop}>
      <Pane label="folders" width={navWidth} onWidth={setNavWidth} min={180} max={360} edge="right">
        <div className="flex h-full min-h-0 flex-col bg-page pr-2">
          <Folders
            folders={folders}
            papers={all}
            duplicates={aside.groups?.length ?? 0}
            trashed={aside.trash?.length ?? 0}
            onTrashPaper={(id) => {
              const p = all.find((x) => x.id === id);
              if (p) actions.remove(p);
            }}
            selected={known ? folder : ALL}
            onSelect={setFolder}
            onChanged={(next, moved) => {
              setKept(next);
              // Folders also come from the papers' own, which would show the old path until they reload.
              if (moved)
                papers.edit((list) =>
                  list.map((p) => ({
                    ...p,
                    collections: p.collections?.map((c) => followed(c, moved.from, moved.to)),
                  })),
                );
              papers.refresh();
            }}
            onDropPaper={(id, target) => void dropPaper(id, target)}
            onDropFiles={(files, target) => {
              depth.current = 0;
              setDragging(0);
              void addFiles(files, target);
            }}
          />
        </div>
      </Pane>

      {folder === DAILY ? (
        daily
      ) : folder === TRASH ? (
        <TrashView
          trash={aside.trash}
          papers={all}
          onChanged={() => {
            aside.refresh();
            papers.refresh();
          }}
        />
      ) : folder === DUPLICATES ? (
        <DuplicatesView groups={aside.groups} onChanged={aside.refresh} onOpen={open} />
      ) : folder === NOTES ? (
        <NotesView
          papers={all}
          onOpenNotes={(p, block) => {
            if (block !== undefined) useNoteInbox.getState().show(p.id, block);
            router.push(`/p/${p.id}?show=notes`);
          }}
          onOpenAt={(p, boxes) => {
            if (boxes.length) useJump.getState().go(p.id, boxes);
            router.push(`/p/${p.id}`);
          }}
        />
      ) : (
        <main className="@container flex min-h-0 min-w-0 flex-1 flex-col bg-surface">
          <div className="grid h-14 shrink-0 grid-cols-[minmax(3.5rem,1fr)_minmax(0,22rem)_minmax(auto,1fr)] items-center gap-3 px-gutter @xl:grid-cols-[minmax(9rem,1fr)_minmax(0,22rem)_minmax(auto,1fr)]">
            <div className="flex min-w-0 items-center gap-2">
              <TitleIcon className="size-4.5 shrink-0 text-icon" strokeWidth={1.75} aria-hidden />
              <h1 className="fade-end font-sans text-title font-medium text-ink @max-xl:sr-only">
                {title}
              </h1>
              {papers.data && (
                <span className="text-caption text-muted tabular-nums">{shown.length}</span>
              )}
            </div>
            <div className="flex min-w-0 items-center gap-1">
              <SearchField
                ref={search}
                label="Find a paper"
                plain
                className="min-w-0 flex-1"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <AddPapers
                open={adding}
                onOpenChange={setAdding}
                onAdded={added}
                onFiles={(files) => void addFiles(files, realFolder)}
              />
            </div>
            <div className="flex items-center justify-end gap-1">
              {listing !== "table" && <SortMenu sorting={sorting} onChange={setSorting} />}
              <SegmentedControl
                label="Show papers as"
                size="icon"
                value={listing}
                onChange={setListing}
                options={[
                  { value: "list", label: "List", icon: List },
                  { value: "table", label: "Table", icon: Table },
                  { value: "gallery", label: "Gallery", icon: LayoutGrid },
                ]}
              />
            </div>
          </div>

          {notice && (
            <p
              role="alert"
              className="border-y border-line bg-subtle px-gutter py-2 text-caption text-ink"
            >
              {notice}
            </p>
          )}

          {(selecting || unmapped.length > 0) && (
            <div className="relative h-control-lg shrink-0">
              <Presence show={selecting} className="absolute inset-0">
                <Toolbar label="Chosen papers" className="h-full gap-1 bg-selected px-gutter">
                  <span className="mr-2 text-ui text-ink">{picked.length} chosen</span>
                  <IconButton
                    icon={Sparkles}
                    label="Build maps"
                    size="sm"
                    disabled={!picked.some(needsMap)}
                    onClick={() => void buildMaps(picked.filter(needsMap).map((p) => p.id))}
                  />
                  <IconButton
                    icon={FolderInput}
                    label="Move to a folder"
                    size="sm"
                    onClick={() => actions.move(picked)}
                  />
                  <IconButton
                    icon={Trash2}
                    label="Delete"
                    size="sm"
                    danger
                    onClick={() => actions.remove(picked)}
                  />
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
              <Presence show={!selecting && unmapped.length > 0} className="absolute inset-0">
                <div
                  className="flex h-full items-center gap-2 bg-subtle px-gutter text-caption text-body"
                  data-testid="build-bar"
                >
                  {unmapped.length} {unmapped.length === 1 ? "paper has" : "papers have"} no map
                  yet.
                  <IconButton
                    icon={Sparkles}
                    label={unmapped.length === 1 ? "Build its map" : "Build all their maps"}
                    size="sm"
                    onClick={() => void buildMaps(unmapped.map((p) => p.id))}
                  />
                </div>
              </Presence>
            </div>
          )}

          <div className="no-hscrollbar min-h-0 flex-1 overflow-auto">
            {papers.data === null ? (
              !papers.error && (
                <Delayed>
                  <Loading label="Opening your library">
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
                </Delayed>
              )
            ) : !shown.length ? (
              <EmptyState
                icon={FileDown}
                title={
                  !all.length && !arriving.length
                    ? "Nothing here yet"
                    : query.trim()
                      ? "No paper matches."
                      : "No papers in this folder yet."
                }
                action={
                  !all.length &&
                  !arriving.length && (
                    <Button variant="primary" icon={Plus} onClick={() => setAdding(true)}>
                      Add papers
                    </Button>
                  )
                }
              >
                {!all.length && !arriving.length && "Drop PDFs here, or add them by link or file."}
              </EmptyState>
            ) : listing === "gallery" ? (
              <PaperGallery
                papers={shown}
                chosen={ticked}
                onChoose={toggle}
                selected={selected}
                onSelect={setSelected}
                onOpen={open}
                menu={menu}
              />
            ) : listing === "table" ? (
              <PaperTable
                papers={shown}
                sorting={sorting}
                onSort={(key) => setSorting(nextSorting(sorting, key))}
                chosen={ticked}
                onChoose={toggle}
                onChooseAll={(on) =>
                  setChosen((was) => {
                    const next = new Set(was);
                    for (const p of shown)
                      if (!on) next.delete(p.id);
                      else if (!p.id.startsWith(PENDING)) next.add(p.id);
                    return next;
                  })
                }
                selected={selected}
                onSelect={setSelected}
                onOpen={open}
                menu={menu}
              />
            ) : (
              <ul data-testid="papers">
                {shown.map((p) => (
                  <PaperRow
                    key={p.id}
                    paper={p}
                    actions={actions}
                    chosen={ticked.has(p.id)}
                    selecting={selecting}
                    onChoose={() => toggle(p.id)}
                    selected={selected === p.id}
                    onSelect={() => setSelected(p.id)}
                    onOpen={() => open(p)}
                  />
                ))}
              </ul>
            )}
          </div>
        </main>
      )}

      <Pane
        label="paper details"
        width={itemWidth}
        onWidth={setItemWidth}
        min={300}
        max={560}
        edge="left"
        open={Boolean(paper) && !isView(folder)}
      >
        <aside aria-label="Paper details" className="h-full min-h-0 bg-page">
          {paper && (
            <ItemPane
              key={paper.id}
              paper={paper}
              actions={actions}
              onOpen={(show) => open(paper, show)}
              onClose={() => setSelected(null)}
            />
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
            <p className="text-ui text-muted">
              {realFolder ? `Into ${title}` : "Into your library"}
            </p>
          </div>
        </div>
      </Presence>
      {actions.dialog}
    </div>
  );
}
