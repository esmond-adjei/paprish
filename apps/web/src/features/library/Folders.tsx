"use client";

import {
  ChevronRight,
  Folder,
  FolderOpen,
  FolderPlus,
  Inbox,
  Library,
  NotebookPen,
} from "lucide-react";
import { type DragEvent, type ReactNode, useEffect, useState } from "react";
import { Dialog, field } from "@/components/Dialog";
import { Menu, menuDanger } from "@/components/Menu";
import { IconButton } from "@/components/ui/IconButton";
import { api, explain } from "@/lib/api";
import { notify } from "@/stores/notices";
import type { PaperRecord } from "@/types/library";
import { ALL, inFolder, NOTES, PAPER_DRAG, SEP, UNFILED, within } from "./folders";

const nameOf = (path: string) => path.split(SEP).at(-1) ?? path;
const parentOf = (path: string) => path.split(SEP).slice(0, -1).join(SEP);

type Ask = { kind: "new"; parent: string } | { kind: "rename"; path: string };

const OPEN_KEY = "paprish.folders.open";

const hasFiles = (e: DragEvent) => e.dataTransfer.types.includes("Files");

/** The folder tree beside the paper list; folders take dropped papers and PDFs. */
export function Folders({
  folders,
  papers,
  selected,
  onSelect,
  onChanged,
  onDropPaper,
  onDropFiles,
}: {
  folders: string[];
  papers: PaperRecord[];
  selected: string;
  onSelect: (folder: string) => void;
  onChanged: (folders: string[]) => void;
  onDropPaper: (paperId: string, folder: string | null) => void;
  onDropFiles: (files: File[], folder: string | null) => void;
}) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [ask, setAsk] = useState<Ask | null>(null);
  const [name, setName] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);

  useEffect(() => {
    try {
      setOpen(new Set(JSON.parse(localStorage.getItem(OPEN_KEY) ?? "[]")));
    } catch {}
  }, []);
  const toggle = (path: string) =>
    setOpen((was) => {
      const next = new Set(was);
      if (!next.delete(path)) next.add(path);
      localStorage.setItem(OPEN_KEY, JSON.stringify([...next]));
      return next;
    });

  const count = (folder: string) => inFolder(papers, folder).length;
  const kids = (parent: string) =>
    folders.filter((f) => parentOf(f) === parent && (parent !== "" || !f.includes(SEP)));

  const run = async (work: Promise<string[]>, then?: () => void) => {
    setProblem(null);
    try {
      onChanged(await work);
      setAsk(null);
      then?.();
    } catch (e) {
      setProblem(explain(e));
    }
  };
  const confirm = () => {
    if (!ask) return;
    const n = name.trim();
    if (!n) return;
    if (n.includes(SEP)) return setProblem("A folder name cannot contain ' / '.");
    if (ask.kind === "new") {
      const path = ask.parent ? `${ask.parent}${SEP}${n}` : n;
      return run(api.addFolder(path), () => {
        if (ask.parent) setOpen((was) => new Set([...was, ask.parent]));
        onSelect(path);
      });
    }
    const parent = parentOf(ask.path);
    const to = parent ? `${parent}${SEP}${n}` : n;
    return run(api.renameFolder(ask.path, to), () => {
      if (selected !== ALL && selected !== UNFILED && within(selected, ask.path))
        onSelect(to + selected.slice(ask.path.length));
    });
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
      notify({ text: `Could not delete the folder: ${explain(e)}` });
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
            notify({ text: `Could not bring the folder back: ${explain(e)}` });
          }
        },
      },
    });
  };
  const start = (next: Ask) => {
    setProblem(null);
    setName(next.kind === "rename" ? nameOf(next.path) : "");
    setAsk(next);
  };

  const drop = (target: string | null, key: string) => ({
    onDragOver: (e: DragEvent) => {
      const paper = e.dataTransfer.types.includes(PAPER_DRAG);
      if (!paper && !hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = paper ? "move" : "copy";
      setOver(key);
    },
    onDragLeave: () => setOver((o) => (o === key ? null : o)),
    onDrop: (e: DragEvent) => {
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
      <div
        className={`group relative flex items-center rounded-sm ${over === key ? "bg-selected outline-2 -outline-offset-2 outline-accent" : ""}`}
        style={{ paddingLeft: depth * 16 }}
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
          className="flex h-row min-w-0 flex-1 items-center gap-2 rounded-sm pl-1.5 text-left text-ui text-body group-hover:text-ink hover:bg-hover aria-[current=page]:bg-selected aria-[current=page]:text-accent"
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
            className="pr-2 font-mono text-caption text-muted tabular-nums opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100"
          >
            {count || ""}
          </span>
        </button>
        <span className="flex w-7 shrink-0 justify-center opacity-0 group-focus-within:opacity-100 group-hover:opacity-100">
          {menu}
        </span>
      </div>
    );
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
        {folders.length > 0 && <li>{row(UNFILED, null, Inbox, "Library", count(UNFILED), 0)}</li>}
        <li>
          <button
            type="button"
            aria-current={selected === NOTES ? "page" : undefined}
            onClick={() => onSelect(NOTES)}
            className="flex h-row w-full min-w-0 items-center gap-2 rounded-sm pl-1.5 text-left text-ui text-body hover:bg-hover hover:text-ink aria-[current=page]:bg-selected aria-[current=page]:text-accent"
          >
            <NotebookPen className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
            Notes
          </button>
        </li>
      </ul>
      <ul className="mt-3 grid gap-0.5 px-1.5">{kids("").map((f) => branch(f, 0))}</ul>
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
              : "Rename folder"
          }
          action={ask.kind === "new" ? "Create" : "Rename"}
          onClose={() => setAsk(null)}
          onConfirm={() => void confirm()}
        >
          <input
            className={field}
            aria-label="Folder name"
            value={name}
            maxLength={200}
            onChange={(e) => setName(e.target.value)}
          />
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
