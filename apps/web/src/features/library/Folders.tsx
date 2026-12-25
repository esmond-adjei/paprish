"use client";

import {
  CalendarCheck2,
  ChevronRight,
  CornerLeftUp,
  Folder,
  FolderOpen,
  FolderPlus,
  Inbox,
  Layers2,
  Library,
  NotebookPen,
  Trash2,
} from "lucide-react";
import { type DragEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { Dialog, field } from "@/components/Dialog";
import { Menu, menuDanger } from "@/components/Menu";
import { IconButton } from "@/components/ui/IconButton";
import { api, explain } from "@/lib/api";
import { notify } from "@/stores/notices";
import type { PaperRecord } from "@/types/library";
import {
  ALL,
  canMove,
  DAILY,
  DUPLICATES,
  FOLDER_DRAG,
  followed,
  inFolder,
  NOTES,
  nameOf,
  PAPER_DRAG,
  parentOf,
  pathIn,
  SEP,
  TRASH,
  UNFILED,
  within,
} from "./folderPaths";

type Ask =
  | { kind: "new"; parent: string }
  | { kind: "rename"; path: string }
  | { kind: "move"; path: string };

/** The drop place for taking a folder out to the top level. */
const TOP = "\u0000top";
/** How long a folder is held over a closed one before it opens. */
const SPRING_MS = 600;

const OPEN_KEY = "paprish.folders.open";

const taken = (parent: string, name: string) =>
  `${parent ? nameOf(parent) : "The top level"} already has a folder named ${name}.`;

const hasFiles = (e: DragEvent) => e.dataTransfer.types.includes("Files");

/** The folder tree beside the paper list; folders take dropped papers and PDFs. */
export function Folders({
  folders,
  papers,
  duplicates,
  trashed,
  selected,
  onSelect,
  onChanged,
  onTrashPaper,
  onDropPaper,
  onDropFiles,
}: {
  folders: string[];
  papers: PaperRecord[];
  /** How many groups of duplicates there are, and papers in the trash. */
  duplicates: number;
  trashed: number;
  selected: string;
  onSelect: (folder: string) => void;
  /** `moved` names a folder that changed path, so its papers can follow before they reload. */
  onChanged: (folders: string[], moved?: { from: string; to: string }) => void;
  onTrashPaper: (paperId: string) => void;
  onDropPaper: (paperId: string, folder: string | null) => void;
  onDropFiles: (files: File[], folder: string | null) => void;
}) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [ask, setAsk] = useState<Ask | null>(null);
  const [name, setName] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const spring = useRef<{ key: string; timer: number } | null>(null);
  const shown = useRef(selected);
  shown.current = selected;

  useEffect(() => {
    try {
      setOpen(new Set(JSON.parse(localStorage.getItem(OPEN_KEY) ?? "[]")));
    } catch {}
  }, []);
  const keepOpen = (change: (was: ReadonlySet<string>) => Set<string>) =>
    setOpen((was) => {
      const next = change(was);
      localStorage.setItem(OPEN_KEY, JSON.stringify([...next]));
      return next;
    });
  const toggle = (path: string) =>
    keepOpen((was) => {
      const next = new Set(was);
      if (!next.delete(path)) next.add(path);
      return next;
    });
  const unfold = (path: string) => keepOpen((was) => new Set([...was, path]));
  /** Keeps the open folders and the chosen one through a change of path. */
  const follow = (from: string, to: string) => {
    keepOpen((was) => new Set([...was].map((p) => followed(p, from, to))));
    const now = followed(shown.current, from, to);
    if (now !== shown.current) onSelect(now);
  };
  /** Moves a folder with all it holds; the notice's Undo moves it back. */
  const relocate = async (path: string, parent: string) => {
    if (!canMove(path, parent)) return;
    const name = nameOf(path);
    const to = pathIn(parent, name);
    const place = parent ? nameOf(parent) : "The top level";
    if (folders.includes(to)) {
      notify({ text: taken(parent, name) });
      return;
    }
    const go = async (from: string, to: string) => {
      try {
        onChanged(await api.renameFolder(from, to), { from, to });
        follow(from, to);
        return true;
      } catch (e) {
        notify({ text: `Couldn't move the folder: ${explain(e)}` });
        return false;
      }
    };
    if (!(await go(path, to))) return;
    if (parent) unfold(parent);
    notify({
      text: parent ? `Moved ${name} into ${place}` : `Moved ${name} to the top level`,
      ms: 8000,
      action: { label: "Undo", run: () => void go(to, path) },
    });
  };

  const count = (folder: string) => inFolder(papers, folder).length;
  const kids = (parent: string) =>
    folders.filter((f) => parentOf(f) === parent && (parent !== "" || !f.includes(SEP)));

  const run = async (
    work: Promise<string[]>,
    then?: () => void,
    moved?: { from: string; to: string },
  ) => {
    setProblem(null);
    try {
      onChanged(await work, moved);
      setAsk(null);
      then?.();
    } catch (e) {
      setProblem(explain(e));
    }
  };
  const confirm = () => {
    if (!ask) return;
    if (ask.kind === "move") {
      setAsk(null);
      return relocate(ask.path, name);
    }
    const n = name.trim();
    if (!n) return;
    if (n.includes(SEP)) return setProblem("A folder name can't contain ' / '.");
    if (ask.kind === "new") {
      const path = pathIn(ask.parent, n);
      return run(api.addFolder(path), () => {
        if (ask.parent) unfold(ask.parent);
        onSelect(path);
      });
    }
    const to = pathIn(parentOf(ask.path), n);
    if (to !== ask.path && folders.includes(to)) return setProblem(taken(parentOf(ask.path), n));
    return run(api.renameFolder(ask.path, to), () => follow(ask.path, to), { from: ask.path, to });
  };
  /** Deletes at once; the notice's Undo puts back the folders and each paper's place in them. */
  const remove = async (path: string) => {
    const paths = folders.filter((f) => within(f, path)).sort((a, b) => a.length - b.length);
    const placed = papers
      .filter((p) => p.collections?.some((c) => within(c, path)))
      .map((p) => ({ id: p.id, collections: p.collections ?? [] }));
    try {
      onChanged(await api.deleteFolder(path));
    } catch (e) {
      notify({ text: `Couldn't delete the folder: ${explain(e)}` });
      return;
    }
    if (selected !== ALL && selected !== UNFILED && within(selected, path)) onSelect(ALL);
    notify({
      text: `Deleted ${nameOf(path)}`,
      ms: 8000,
      action: {
        label: "Undo",
        run: async () => {
          try {
            let now = folders;
            for (const f of paths) now = await api.addFolder(f);
            await Promise.all(placed.map((p) => api.move(p.id, p.collections)));
            onChanged(now);
          } catch (e) {
            notify({ text: `Couldn't restore the folder: ${explain(e)}` });
          }
        },
      },
    });
  };
  const start = (next: Ask) => {
    setProblem(null);
    setName(
      next.kind === "rename" ? nameOf(next.path) : next.kind === "move" ? parentOf(next.path) : "",
    );
    setAsk(next);
  };

  const unspring = () => {
    if (spring.current) window.clearTimeout(spring.current.timer);
    spring.current = null;
  };
  const endDrag = () => {
    unspring();
    setOver(null);
    setDragging(null);
  };
  useEffect(() => () => window.clearTimeout(spring.current?.timer), []);

  const drop = (target: string | null, key: string) => ({
    onDragOver: (e: DragEvent) => {
      if (spring.current?.key !== key) {
        unspring();
        if (target && !open.has(target) && target !== dragging && kids(target).length)
          spring.current = { key, timer: window.setTimeout(() => unfold(target), SPRING_MS) };
      }
      if (dragging !== null) {
        e.stopPropagation();
        const into = key === TOP ? "" : target;
        if (into === null || !canMove(dragging, into)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        setOver(key);
        return;
      }
      const paper = e.dataTransfer.types.includes(PAPER_DRAG);
      if (!paper && !hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = paper ? "move" : "copy";
      setOver(key);
    },
    onDragLeave: (e: DragEvent) => {
      if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
      if (spring.current?.key === key) unspring();
      setOver((o) => (o === key ? null : o));
    },
    onDrop: (e: DragEvent) => {
      unspring();
      if (dragging !== null) {
        e.preventDefault();
        e.stopPropagation();
        const into = key === TOP ? "" : target;
        endDrag();
        if (into !== null) void relocate(dragging, into);
        return;
      }
      const id = e.dataTransfer.getData(PAPER_DRAG);
      if (!id && !hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      setOver(null);
      if (id) onDropPaper(id, target);
      else onDropFiles([...e.dataTransfer.files], target);
    },
  });

  const row = (
    key: string,
    target: string | null,
    icon: typeof Folder,
    name: string,
    count: number,
    depth: number,
    toggle?: ReactNode,
    menu?: ReactNode,
  ) => {
    const Icon = icon;
    return (
      // biome-ignore lint/a11y/noStaticElementInteractions: dragging has its menu twin, Move
      <div
        className={`group relative flex items-center rounded-sm ${over === key ? "bg-selected outline-2 -outline-offset-2 outline-accent" : ""} ${dragging !== null && within(key, dragging) ? "opacity-50" : ""}`}
        style={{ paddingLeft: depth * 16 }}
        draggable={target !== null}
        onDragStart={(e) => {
          if (target === null) return;
          e.dataTransfer.setData(FOLDER_DRAG, target);
          e.dataTransfer.effectAllowed = "move";
          // Chrome drops a drag whose page changes while it starts.
          window.setTimeout(() => setDragging(target));
        }}
        onDragEnd={endDrag}
        data-testid={key === ALL || key === UNFILED ? undefined : "folder"}
        {...drop(target, key)}
      >
        {/* The open/close arrow stands in for the folder's icon while the row is pointed at. */}
        {toggle && (
          <span
            className="absolute top-1/2 z-1 -translate-y-1/2 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
            style={{ left: depth * 16 + 2 }}
          >
            {toggle}
          </span>
        )}
        <button
          type="button"
          aria-current={selected === key ? "page" : undefined}
          onClick={() => onSelect(key)}
          className="flex h-row min-w-0 flex-1 items-center gap-2 rounded-sm pl-1.5 text-left text-ui text-body group-hover:bg-hover group-hover:text-ink aria-[current=page]:bg-selected aria-[current=page]:text-accent"
        >
          <Icon
            className={`size-4 shrink-0 ${toggle ? "group-focus-within:opacity-0 group-hover:opacity-0" : ""}`}
            strokeWidth={1.75}
            aria-hidden
          />
          <span className="min-w-0 flex-1 fade-end" title={name}>
            {name}
          </span>
          <span
            aria-hidden
            className="pr-9 text-caption text-muted tabular-nums opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100"
          >
            {count || ""}
          </span>
        </button>
        {menu && (
          <span className="absolute top-1/2 right-0 flex w-7 -translate-y-1/2 justify-center opacity-0 group-focus-within:opacity-100 group-hover:opacity-100">
            {menu}
          </span>
        )}
      </div>
    );
  };

  const view = (key: string, Icon: typeof Folder, name: string, count = 0) => (
    <button
      type="button"
      aria-current={selected === key ? "page" : undefined}
      onClick={() => onSelect(key)}
      className="flex h-row w-full min-w-0 items-center gap-2 rounded-sm pl-1.5 text-left text-ui text-body hover:bg-hover hover:text-ink aria-[current=page]:bg-selected aria-[current=page]:text-accent"
    >
      <Icon className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
      <span className="min-w-0 flex-1 fade-end">{name}</span>
      {count > 0 && (
        <span aria-hidden className="pr-9 text-caption text-muted tabular-nums">
          {count}
        </span>
      )}
    </button>
  );
  const bin = {
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes(PAPER_DRAG)) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = "move";
      setOver(TRASH);
    },
    onDragLeave: () => setOver((o) => (o === TRASH ? null : o)),
    onDrop: (e: DragEvent) => {
      const id = e.dataTransfer.getData(PAPER_DRAG);
      if (!id) return;
      e.preventDefault();
      e.stopPropagation();
      setOver(null);
      onTrashPaper(id);
    },
  };

  const branch = (path: string, depth: number) => {
    const children = kids(path);
    const isOpen = open.has(path);
    return (
      <li key={path}>
        {row(
          path,
          path,
          isOpen && children.length ? FolderOpen : Folder,
          nameOf(path),
          count(path),
          depth,
          children.length > 0 && (
            <IconButton
              icon={ChevronRight}
              size="sm"
              label={isOpen ? `Close ${nameOf(path)}` : `Open ${nameOf(path)}`}
              aria-expanded={isOpen}
              onClick={() => toggle(path)}
              className={`[&>svg]:transition-transform [&>svg]:duration-150 ${isOpen ? "[&>svg]:rotate-90" : ""}`}
            />
          ),
          <Menu label={`Actions for folder ${nameOf(path)}`} size="sm">
            {(item) => (
              <>
                <button
                  type="button"
                  className={item}
                  onClick={() => start({ kind: "new", parent: path })}
                >
                  New folder inside
                </button>
                <button
                  type="button"
                  className={item}
                  onClick={() => start({ kind: "rename", path })}
                >
                  Rename
                </button>
                <button
                  type="button"
                  className={item}
                  onClick={() => start({ kind: "move", path })}
                >
                  Move
                </button>
                <button
                  type="button"
                  className={menuDanger(item)}
                  onClick={() => void remove(path)}
                >
                  Delete
                </button>
              </>
            )}
          </Menu>,
        )}
        {children.length > 0 && (
          <ul
            data-open={isOpen}
            className="overflow-hidden transition-[height,visibility] transition-discrete duration-200 ease-(--ease) data-[open=false]:invisible data-[open=false]:h-0"
          >
            {children.map((c) => branch(c, depth + 1))}
          </ul>
        )}
      </li>
    );
  };

  return (
    <nav
      aria-label="Folders"
      className="flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto py-2"
    >
      <div className="mb-1 flex h-control items-center px-1.5">
        <IconButton
          icon={FolderPlus}
          label="New folder"
          onClick={() => start({ kind: "new", parent: "" })}
        />
      </div>
      <ul className="grid gap-0.5 px-1.5">
        <li>{row(ALL, null, Library, "All papers", papers.length, 0)}</li>
        {folders.length > 0 && <li>{row(UNFILED, null, Inbox, "No folder", count(UNFILED), 0)}</li>}
        <li>{view(DAILY, CalendarCheck2, "Daily five")}</li>
        <li>{view(NOTES, NotebookPen, "Notes")}</li>
        <li>{view(DUPLICATES, Layers2, "Duplicates", duplicates)}</li>
        <li
          data-testid="trash"
          className={`rounded-sm ${over === TRASH ? "bg-danger-pale outline-2 -outline-offset-2 outline-danger" : ""}`}
          {...bin}
        >
          {view(TRASH, Trash2, "Trash", trashed)}
        </li>
      </ul>
      <ul className="mt-3 grid gap-0.5 px-1.5">{kids("").map((f) => branch(f, 0))}</ul>
      {dragging !== null && parentOf(dragging) !== "" && (
        <div
          data-testid="folder-top"
          className={`mx-1.5 mt-1 flex h-row shrink-0 items-center gap-2 rounded-sm border border-dashed pl-1.5 text-ui ${over === TOP ? "border-accent bg-selected text-accent" : "border-line-strong text-muted"}`}
          {...drop(null, TOP)}
        >
          <CornerLeftUp className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
          <span className="fade-end">Move to the top level</span>
        </div>
      )}
      {problem && !ask && (
        <p role="alert" className="mt-2 px-gutter text-caption text-ink">
          {problem}
        </p>
      )}
      {ask && (
        <Dialog
          title={
            ask.kind === "new"
              ? ask.parent
                ? `New folder in ${nameOf(ask.parent)}`
                : "New folder"
              : ask.kind === "move"
                ? `Move ${nameOf(ask.path)}`
                : "Rename folder"
          }
          action={{ new: "Create", rename: "Rename", move: "Move" }[ask.kind]}
          onClose={() => setAsk(null)}
          onConfirm={() => void confirm()}
        >
          {ask.kind === "move" ? (
            <select
              className={field}
              aria-label="Into"
              value={name}
              onChange={(e) => setName(e.target.value)}
            >
              <option value="">The top level</option>
              {folders
                .filter((f) => !within(f, ask.path))
                .map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
            </select>
          ) : (
            <input
              className={field}
              aria-label="Folder name"
              value={name}
              maxLength={200}
              onChange={(e) => setName(e.target.value)}
            />
          )}
          {problem && (
            <p role="alert" className="mt-2 text-ink">
              {problem}
            </p>
          )}
        </Dialog>
      )}
    </nav>
  );
}
