"use client";

import { ArrowUpRight, Check, Clock, Highlighter, Layers2, type LucideIcon } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { IconButton } from "@/components/ui/IconButton";
import { MapWindow, NotesWindow, PaperChat } from "@/components/ui/WindowIcons";
import { api, explain } from "@/lib/api";
import { minutes } from "@/lib/reading";
import { useFiling } from "@/stores/filing";
import { notify } from "@/stores/notices";
import { useTabs } from "@/stores/tabs";
import { useTrash } from "@/stores/trash";
import type { DuplicateCopy, DuplicateGroup, PaperRecord } from "@/types/library";
import { factsOf, gains, groupKey, losesMap } from "./duplicates";
import { Sheet } from "./Sheet";

/** How long the other sheets take to slide under the kept one. */
const SLIDE_MS = 320;

/** What was made in a copy, as small counts beside the windows' own icons. */
function Made({ copy }: { copy: DuplicateCopy }) {
  const marks: [LucideIcon, string, string | null][] = [
    [Highlighter, "Highlights", copy.highlights ? String(copy.highlights) : null],
    [PaperChat, "Chats", copy.chats ? String(copy.chats) : null],
    [NotesWindow, "Has notes", copy.has_notes ? "" : null],
    [MapWindow, "Has a map", copy.paper.graph_version ? "" : null],
    [Clock, "Time read", (copy.read_seconds ?? 0) >= 60 ? minutes(copy.read_seconds ?? 0) : null],
  ];
  return (
    <span className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-2 text-caption text-muted">
      {marks.map(
        ([Icon, label, text]) =>
          text !== null && (
            <span key={label} title={label} className="flex items-center gap-1.5 tabular-nums">
              <Icon className="size-3.5" strokeWidth={1.75} aria-hidden />
              <span className="sr-only">{label}</span>
              {text}
            </span>
          ),
      )}
    </span>
  );
}

/** One copy: its sheet stands up straight when kept, and leans back when not. */
function Copy({
  copy,
  facts,
  group,
  on,
  merging,
  onKeep,
  onOpen,
}: {
  copy: DuplicateCopy;
  facts: string[];
  group: string;
  on: boolean;
  merging: boolean;
  onKeep: () => void;
  onOpen: () => void;
}) {
  const p = copy.paper;
  const sheet = useRef<HTMLSpanElement>(null);
  const [slide, setSlide] = useState<string | null>(null);
  useLayoutEffect(() => {
    const el = sheet.current;
    const kept = el?.closest("section")?.querySelector<HTMLElement>("[data-kept] [data-sheet]");
    if (!merging || !el || !kept || kept === el) return setSlide(null);
    const a = el.getBoundingClientRect();
    const b = kept.getBoundingClientRect();
    setSlide(`translate(${b.x - a.x}px, ${b.y - a.y}px)`);
  }, [merging]);
  const [first, ...rest] = facts;
  return (
    <div data-kept={on || undefined} className={`group relative min-w-0 ${on ? "z-1" : ""}`}>
      <label className="flex min-w-0 cursor-pointer gap-4">
        <input
          type="radio"
          name={group}
          checked={on}
          disabled={merging}
          onChange={onKeep}
          aria-label={`Keep the copy: ${facts.join(", ") || p.title}`}
          className="peer sr-only"
        />
        <span
          ref={sheet}
          data-sheet
          className={`relative w-28 shrink-0 rounded-xs outline-offset-3 transition-[transform,opacity,outline-color] ease-(--ease) peer-focus-visible:outline-accent ${
            on
              ? "outline-2 outline-accent"
              : "-rotate-3 scale-92 opacity-55 outline-2 outline-transparent group-hover:-rotate-1 group-hover:scale-96 group-hover:opacity-90"
          }`}
          style={{
            transitionDuration: `${SLIDE_MS}ms`,
            ...(slide ? { transform: slide, opacity: 0, rotate: "0deg" } : {}),
          }}
        >
          <Sheet
            paper={p}
            src={api.thumbnailUrl(p.id)}
            className={on ? "shadow-(--overlay-shadow)" : ""}
          />
          <span
            aria-hidden
            className={`absolute -right-2 -bottom-2 grid size-5.5 place-items-center rounded-full bg-accent text-on-accent transition-[scale] duration-200 ease-(--ease) ${on ? "scale-100" : "scale-0"}`}
          >
            <Check className="size-3.5" strokeWidth={2.5} />
          </span>
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5 py-1 text-caption text-muted">
          <span
            className={`fade-lines-2 text-ui transition-colors ${on ? "text-ink" : "text-body"}`}
          >
            {first ?? "Same details"}
          </span>
          {rest.map((text) => (
            <span key={text} className="fade-end" title={text}>
              {text}
            </span>
          ))}
          <Made copy={copy} />
        </span>
      </label>
      <IconButton
        icon={ArrowUpRight}
        size="sm"
        label="Open this copy"
        className="absolute top-1 left-20 bg-surface opacity-0 shadow-(--overlay-shadow) group-hover:opacity-100 focus-visible:opacity-100"
        onClick={onOpen}
      />
    </div>
  );
}

function Group({
  group,
  keep,
  merging,
  onKeep,
  onMerge,
  onApart,
  onOpen,
}: {
  group: DuplicateGroup;
  keep: string;
  merging: boolean;
  onKeep: (id: string) => void;
  onMerge: () => void;
  onApart: () => void;
  onOpen: (p: PaperRecord) => void;
}) {
  const name = useId();
  const { shared, own } = factsOf(group.copies);
  const title = group.copies.find((c) => c.paper.id === keep)?.paper.title ?? "";
  const gain = gains(group.copies, keep);
  return (
    <section
      aria-label={title}
      data-testid="duplicates"
      className="@container rounded-md border border-line-strong bg-surface p-5"
    >
      <h2 className="fade-lines-2 font-sans text-reading font-medium text-ink" title={title}>
        {title}
      </h2>
      {shared.length > 0 && (
        <p className="mt-0.5 fade-end text-caption text-muted">{shared.join(" · ")}</p>
      )}
      <div
        role="radiogroup"
        aria-label="Copy to keep"
        className="mt-5 grid grid-cols-1 gap-x-8 gap-y-6 @xl:grid-cols-2"
      >
        {group.copies.map((c, i) => (
          <Copy
            key={c.paper.id}
            copy={c}
            facts={own[i] ?? []}
            group={name}
            on={c.paper.id === keep}
            merging={merging}
            onKeep={() => onKeep(c.paper.id)}
            onOpen={() => onOpen(c.paper)}
          />
        ))}
      </div>
      <div className="mt-4 flex items-center justify-end gap-2">
        <p role="status" className="mr-auto min-w-0 text-caption text-muted">
          {[gain, losesMap(group.copies, keep) ? "Leaves the map behind" : null]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <Button variant="ghost" size="sm" disabled={merging} onClick={onApart}>
          Not duplicates
        </Button>
        <Button variant="primary" size="sm" loading={merging} onClick={onMerge}>
          Merge
        </Button>
      </div>
    </section>
  );
}

/** Papers that look like copies of each other, to merge or tell apart. */
export function DuplicatesView({
  groups,
  onChanged,
  onOpen,
}: {
  groups: DuplicateGroup[] | null;
  onChanged: () => void;
  onOpen: (p: PaperRecord) => void;
}) {
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [merging, setMerging] = useState<ReadonlySet<string>>(new Set());
  const [done, setDone] = useState<ReadonlySet<string>>(new Set());
  // A group settled here can come back later, such as when its copy is restored from the trash.
  useEffect(() => {
    const listed = new Set(groups?.map(groupKey));
    setDone((was) =>
      [...was].every((k) => listed.has(k)) ? was : new Set([...was].filter((k) => listed.has(k))),
    );
  }, [groups]);
  const shown = groups?.filter((g) => !done.has(groupKey(g))) ?? null;
  const keepOf = (g: DuplicateGroup) => chosen[groupKey(g)] ?? g.copies[0]?.paper.id ?? "";
  const changed = (kept: string[]) => {
    for (const id of kept) useTabs.getState().reload(id);
    useFiling.getState().changed();
    onChanged();
  };

  const merge = async (wanted: DuplicateGroup[]) => {
    const keys = wanted.map(groupKey);
    setMerging((was) => new Set([...was, ...keys]));
    const slid = new Promise((r) => window.setTimeout(r, SLIDE_MS));
    const merged: { key: string; keep: string; others: string[] }[] = [];
    try {
      for (const g of wanted) {
        const keep = keepOf(g);
        const others = g.copies.map((c) => c.paper.id).filter((id) => id !== keep);
        await api.mergeDuplicates({ keep, others });
        merged.push({ key: groupKey(g), keep, others });
        for (const id of others) useTabs.getState().close(id);
      }
    } catch (e) {
      notify({ text: `Couldn't merge: ${explain(e)}` });
    }
    await slid;
    setMerging((was) => new Set([...was].filter((k) => !keys.includes(k))));
    if (!merged.length) return;
    const gone = new Set(merged.map((m) => m.key));
    setDone((was) => new Set([...was, ...gone]));
    const kept = merged.map((m) => m.keep);
    changed(kept);
    const copies = merged.reduce((n, m) => n + m.others.length + 1, 0);
    notify({
      text:
        merged.length === 1
          ? `Merged ${copies} copies into one`
          : `Merged ${copies} copies into ${merged.length} papers`,
      ms: 10_000,
      action: {
        label: "Undo",
        run: async () => {
          // The last merged goes first, so each finds the kept paper as it left it.
          await useTrash.getState().restore(merged.flatMap((m) => m.others).reverse());
          setDone((was) => new Set([...was].filter((k) => !gone.has(k))));
          changed(kept);
        },
      },
    });
  };

  const apart = async (g: DuplicateGroup) => {
    const papers = g.copies.map((c) => c.paper.id);
    const say = async (apart: boolean) => {
      try {
        await api.setApart({ papers, apart });
        setDone((was) => {
          const next = new Set(was);
          if (apart) next.add(groupKey(g));
          else next.delete(groupKey(g));
          return next;
        });
        onChanged();
        return true;
      } catch (e) {
        notify({ text: `That wasn't saved. ${explain(e)}` });
        return false;
      }
    };
    if (await say(true))
      notify({
        text: "Kept as separate papers",
        ms: 8000,
        action: { label: "Undo", run: () => void say(false) },
      });
  };

  return (
    <main aria-label="Duplicates" className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface">
      <div className="flex h-14 shrink-0 items-center gap-2 border-b border-line px-gutter">
        <Layers2 className="size-4.5 shrink-0 text-icon" strokeWidth={1.75} aria-hidden />
        <h1 className="font-sans text-title font-medium text-ink">Duplicates</h1>
        <span className="text-caption text-muted tabular-nums">{shown?.length || ""}</span>
        <span className="flex-1" />
        {(shown?.length ?? 0) > 1 && (
          <Button size="sm" disabled={merging.size > 0} onClick={() => void merge(shown ?? [])}>
            Merge all
          </Button>
        )}
      </div>
      <div className="no-hscrollbar min-h-0 flex-1 overflow-y-auto">
        {shown && !shown.length ? (
          <EmptyState icon={Layers2} title="No duplicates">
            When two of your papers share an arXiv id, a DOI, or a title and author, you'll find
            them here.
          </EmptyState>
        ) : (
          <div className="mx-auto grid max-w-4xl gap-4 p-gutter">
            {shown?.map((g) => {
              const key = groupKey(g);
              return (
                <Group
                  key={key}
                  group={g}
                  keep={keepOf(g)}
                  merging={merging.has(key)}
                  onKeep={(id) => setChosen((was) => ({ ...was, [key]: id }))}
                  onMerge={() => void merge([g])}
                  onApart={() => void apart(g)}
                  onOpen={onOpen}
                />
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
}
