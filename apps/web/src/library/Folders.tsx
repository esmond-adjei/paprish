"use client";

import { ChevronRight, Files, Folder, FolderOpen, FolderPlus, Library } from "lucide-react";
import { type DragEvent, useEffect, useState } from "react";
import { api, explain } from "@/lib/api";
import type { PaperRecord } from "@/types/library";
import { Dialog, field } from "@/ui/Dialog";
import { Menu } from "@/ui/Menu";

export const SEP = " / ";
export const ALL = "";
export const UNFILED = "\u0000unfiled";
export const PAPER_DRAG = "application/x-paprish-paper";

export const within = (path: string, folder: string) =>
  path === folder || path.startsWith(folder + SEP);
const nameOf = (path: string) => path.split(SEP).at(-1) ?? path;
const parentOf = (path: string) => path.split(SEP).slice(0, -1).join(SEP);

/** Papers shown for a folder choice: all, those in no folder, or those in the folder and its subfolders. */
export function inFolder(papers: PaperRecord[], folder: string): PaperRecord[] {
  if (folder === ALL) return papers;
  if (folder === UNFILED) return papers.filter((p) => !p.collections?.length);
  return papers.filter((p) => (p.collections ?? []).some((c) => within(c, folder)));
}

/** The paper's folders after a move: it leaves the folder it was dragged from, or all of them. */
export function movedTo(paper: PaperRecord, target: string | null, from: string): string[] {
  const kept =
    from === ALL || from === UNFILED
      ? []
      : (paper.collections ?? []).filter((c) => !within(c, from));
  return target ? [...new Set([...kept, target])] : kept;
}

type Ask =
  | { kind: "new"; parent: string }
  | { kind: "rename"; path: string }
  | { kind: "delete"; path: string };

const OPEN_KEY = "paprish.folders.open";

/** The folder tree beside the paper list; folders take dropped papers. */
export function Folders({
  folders,
  papers,
  selected,
  onSelect,
  onChanged,
  onDropPaper,
}: {
  folders: string[];
  papers: PaperRecord[];
  selected: string;
  onSelect: (folder: string) => void;
  onChanged: (folders: string[]) => void;
  onDropPaper: (paperId: string, folder: string | null) => void;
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
    if (ask.kind === "delete")
      return run(api.deleteFolder(ask.path), () => {
        if (selected !== ALL && selected !== UNFILED && within(selected, ask.path)) onSelect(ALL);
      });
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
  const start = (next: Ask) => {
    setProblem(null);
    setName(next.kind === "rename" ? nameOf(next.path) : "");
    setAsk(next);
  };

  const drop = (target: string | null, key: string) => ({
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes(PAPER_DRAG)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      setOver(key);
    },
    onDragLeave: () => setOver((o) => (o === key ? null : o)),
    onDrop: (e: DragEvent) => {
      const id = e.dataTransfer.getData(PAPER_DRAG);
      if (!id) return;
      e.preventDefault();
      e.stopPropagation();
      setOver(null);
      onDropPaper(id, target);
    },
  });

  const row = (key: string, active: boolean) =>
    `group flex h-8 items-center gap-1.5 pr-1 text-[14px] ${
      over === key
        ? "bg-accent-pale outline outline-1 outline-accent"
        : active
          ? "bg-accent-pale text-ink"
          : "text-body hover:bg-hover"
    }`;

  const branch = (path: string, depth: number) => {
    const children = kids(path);
    const isOpen = open.has(path);
    const active = selected === path;
    const Icon = active ? FolderOpen : Folder;
    return (
      <li key={path}>
        <div
          className={row(path, active)}
          style={{ paddingLeft: depth * 14 + 2 }}
          data-testid="folder"
          {...drop(path, path)}
        >
          <button
            type="button"
            aria-label={isOpen ? `Close ${nameOf(path)}` : `Open ${nameOf(path)}`}
            aria-expanded={children.length ? isOpen : undefined}
            className={`grid size-5 shrink-0 place-items-center text-icon ${children.length ? "" : "invisible"}`}
            onClick={() => toggle(path)}
          >
            <ChevronRight
              className={`size-3.5 transition-transform ${isOpen ? "rotate-90" : ""}`}
              strokeWidth={2}
            />
          </button>
          <button
            type="button"
            aria-current={active ? "true" : undefined}
            className="flex min-w-0 flex-1 items-center gap-2 text-left"
            onClick={() => onSelect(path)}
          >
            <Icon className="size-4 shrink-0 text-icon" strokeWidth={1.75} />
            <span className="truncate" title={nameOf(path)}>
              {nameOf(path)}
            </span>
          </button>
          <span className="font-mono text-[12px] text-muted">{count(path) || ""}</span>
          <span className="opacity-0 group-focus-within:opacity-100 group-hover:opacity-100">
            <Menu label={`Actions for folder ${nameOf(path)}`}>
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
                    onClick={() => start({ kind: "delete", path })}
                  >
                    Delete
                  </button>
                </>
              )}
            </Menu>
          </span>
        </div>
        {isOpen && children.length > 0 && <ul>{children.map((c) => branch(c, depth + 1))}</ul>}
      </li>
    );
  };

  const fixed = (key: string, label: string, Icon: typeof Library) => (
    <li>
      <button
        type="button"
        aria-current={selected === key ? "true" : undefined}
        className={`${row(key, selected === key)} w-full pl-[29px] text-left`}
        {...drop(null, key)}
        onClick={() => onSelect(key)}
      >
        <Icon className="size-4 shrink-0 text-icon" strokeWidth={1.75} />
        <span className="flex-1 truncate">{label}</span>
        <span className="pr-8 font-mono text-[12px] text-muted">{count(key) || ""}</span>
      </button>
    </li>
  );

  return (
    <nav aria-label="Folders" className="text-[14px]">
      <div className="mb-1 flex h-8 items-center justify-between">
        <h3 className="eyebrow">Folders</h3>
        <button
          type="button"
          className="flex h-7 items-center gap-1.5 px-1.5 text-[13px] text-muted hover:bg-hover hover:text-ink"
          onClick={() => start({ kind: "new", parent: "" })}
        >
          <FolderPlus className="size-4" strokeWidth={1.75} /> New folder
        </button>
      </div>
      <ul>
        <li>
          <button
            type="button"
            aria-current={selected === ALL ? "true" : undefined}
            className={`${row(ALL, selected === ALL)} w-full pl-[29px] text-left`}
            onClick={() => onSelect(ALL)}
          >
            <Files className="size-4 shrink-0 text-icon" strokeWidth={1.75} />
            <span className="flex-1 truncate">All papers</span>
            <span className="pr-8 font-mono text-[12px] text-muted">{papers.length || ""}</span>
          </button>
        </li>
        {folders.length > 0 && fixed(UNFILED, "Library", Library)}
        {kids("").map((f) => branch(f, 0))}
      </ul>
      {problem && !ask && (
        <p role="alert" className="mt-2 text-[13px] text-ink">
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
              : ask.kind === "rename"
                ? "Rename folder"
                : "Delete folder"
          }
          action={ask.kind === "new" ? "Create" : ask.kind === "rename" ? "Rename" : "Delete"}
          onClose={() => setAsk(null)}
          onConfirm={() => void confirm()}
        >
          {ask.kind === "delete" ? (
            <>
              This deletes <b className="font-medium text-ink">{nameOf(ask.path)}</b> and any
              folders inside it. The papers in them stay in your library.
            </>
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
