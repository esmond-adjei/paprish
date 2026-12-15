"use client";

import { ArrowUpRight, Layers2, Network } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { IconButton } from "@/components/ui/IconButton";
import { api, explain } from "@/lib/api";
import { useFiling } from "@/stores/filing";
import { notify } from "@/stores/notices";
import { useTabs } from "@/stores/tabs";
import { useTrash } from "@/stores/trash";
import type { DuplicateGroup, PaperRecord } from "@/types/library";
import { factsOf, groupKey, losesMap, madeIn, outcome, reasonOf } from "./duplicates";
import { Sheet } from "./Sheet";

const SHEETS = 4;
/** How long the sheets take to slide together before the group leaves. */
const SLIDE_MS = 260;

/** The copies as a loose pile with the kept one squared on top; merging slides the rest under it. */
function Pile({
  papers,
  keep,
  merging,
}: {
  papers: PaperRecord[];
  keep: string;
  merging: boolean;
}) {
  const others = papers.filter((p) => p.id !== keep);
  return (
    <div aria-hidden className="relative h-32 w-36 shrink-0 @max-md:hidden">
      {papers.map((p) => {
        const at = others.indexOf(p) + 1;
        if (at >= SHEETS) return null;
        return (
          <span
            key={p.id}
            className="absolute top-1 left-1 w-22 transition-[transform,opacity] duration-(--pile) ease-(--ease)"
            style={{
              ["--pile" as string]: `${SLIDE_MS}ms`,
              zIndex: SHEETS - at,
              opacity: at ? (merging ? 0 : 0.75) : 1,
              transform:
                at && !merging
                  ? `translateX(${at * 1.1}rem) rotate(${at * 4}deg) scale(${1 - at * 0.04})`
                  : "none",
            }}
          >
            <Sheet
              paper={p}
              src={api.thumbnailUrl(p.id)}
              className={at ? "" : "shadow-(--overlay-shadow)"}
            />
          </span>
        );
      })}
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
  const facts = factsOf(group.copies);
  const title = group.copies.find((c) => c.paper.id === keep)?.paper.title ?? "";
  return (
    <section
      aria-label={title}
      data-testid="duplicates"
      className="@container overflow-hidden rounded-md border border-line-strong bg-surface"
    >
      <div className="flex items-start gap-4 p-4">
        <Pile papers={group.copies.map((c) => c.paper)} keep={keep} merging={merging} />
        <div className="min-w-0 flex-1">
          <p className="text-caption text-muted">{reasonOf(group)}</p>
          <h2 className="fade-end font-sans text-reading font-medium text-ink" title={title}>
            {title}
          </h2>
          <div role="radiogroup" aria-label="Copy to keep" className="-mx-2 mt-2 grid gap-0.5">
            {group.copies.map((c, i) => {
              const p = c.paper;
              const on = p.id === keep;
              const made = madeIn(c);
              return (
                <div
                  key={p.id}
                  className={`group relative flex items-start gap-1 rounded-sm pr-1 ${on ? "bg-selected" : "hover:bg-hover"}`}
                >
                  <label className="flex min-w-0 flex-1 cursor-pointer gap-2.5 px-2 py-1.5">
                    <input
                      type="radio"
                      name={name}
                      checked={on}
                      disabled={merging}
                      onChange={() => onKeep(p.id)}
                      aria-label={`Keep ${p.title}, ${facts[i]?.map((f) => f.text).join(", ")}`}
                      className="mt-0.75 size-3.5 shrink-0 accent-accent"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex min-w-0 items-center gap-2 text-ui">
                        <span className="min-w-0 fade-end">
                          {facts[i]?.map((f, n) => (
                            <span key={f.text}>
                              {n > 0 && <span className="text-muted"> · </span>}
                              <span className={f.differs ? "text-ink" : "text-muted"}>
                                {f.text}
                              </span>
                            </span>
                          ))}
                        </span>
                        {p.graph_version && (
                          <span title="Has a map" className="flex shrink-0 text-success">
                            <Network className="size-3.5" strokeWidth={2} aria-hidden />
                            <span className="sr-only">Has a map</span>
                          </span>
                        )}
                      </span>
                      <span className="block fade-end text-caption text-muted">
                        {made.length ? made.join(" · ") : "No highlights or notes"}
                        {p.collections?.length ? ` · in ${p.collections.join(", ")}` : ""}
                      </span>
                    </span>
                  </label>
                  <IconButton
                    icon={ArrowUpRight}
                    size="sm"
                    label="Open this copy"
                    className="mt-1 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                    onClick={() => onOpen(p)}
                  />
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <div className="flex min-h-10 items-center gap-2 border-t border-line bg-subtle py-1.5 pr-1.5 pl-4 text-caption text-muted">
        <p className="min-w-0 flex-1">
          {outcome(group.copies, keep)}
          {losesMap(group.copies, keep) && (
            <span className="text-ink"> This copy has no map, and a map can't move.</span>
          )}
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
      notify({ text: `Could not merge: ${explain(e)}` });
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
        notify({ text: `That was not saved. ${explain(e)}` });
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
        <span className="font-mono text-caption text-muted tabular-nums">
          {shown?.length || ""}
        </span>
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
            Papers that share an arXiv id, a DOI, or a title and author show up here.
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
