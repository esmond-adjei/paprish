"use client";

import {
  ArrowRight,
  Check,
  ChevronDown,
  FileText,
  Folder,
  FolderInput,
  FolderMinus,
  FolderPlus,
  Inbox,
  type LucideIcon,
  Tag,
  Undo2,
} from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { api, explain } from "@/lib/api";
import { useFiling } from "@/stores/filing";
import { notify } from "@/stores/notices";
import type { LibraryAnswer, LibraryChange, LibraryProposal, PaperRecord } from "@/types/library";
import { SEP } from "./folderPaths";
import { kindOf } from "./kinds";

type Action = LibraryChange["action"];

// Enough to recognise the set; the rest open on request.
const SHOWN = 5;

const ACTIONS: Record<Action, { icon: LucideIcon; say: (papers: string) => string }> = {
  move_to_folder: { icon: FolderInput, say: (p) => `Move ${p}` },
  add_to_folder: { icon: FolderPlus, say: (p) => `Add ${p} to` },
  remove_from_folder: { icon: FolderMinus, say: (p) => `Take ${p} out of` },
  add_tag: { icon: Tag, say: (p) => `Tag ${p}` },
  remove_tag: { icon: Tag, say: (p) => `Untag ${p}` },
};

/** Changes that do the same thing with the same folder or tag, said once. */
export function groupsOf(changes: LibraryChange[]): LibraryChange[][] {
  const groups = new Map<string, LibraryChange[]>();
  for (const c of changes) {
    const key = `${c.action}:${c.value}`;
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  return [...groups.values()];
}

/** Where a path leads, its parents quieter than the folder itself. */
function Place({ icon: Icon, path, quiet }: { icon: LucideIcon; path: string; quiet?: boolean }) {
  const parts = path.split(SEP);
  const name = parts.pop();
  return (
    <span
      title={path}
      className={`inline-flex min-w-0 items-center gap-1.5 ${quiet ? "text-muted" : "font-medium text-ink"}`}
    >
      <Icon
        className={`size-3.5 shrink-0 ${quiet ? "" : "text-accent"}`}
        strokeWidth={1.75}
        aria-hidden
      />
      <span className="min-w-0 fade-end">
        {parts.length > 0 && <span className="font-normal text-muted">{parts.join(" / ")} / </span>}
        {name}
      </span>
    </span>
  );
}

function Group({
  changes,
  state,
  foldersOf,
  paperOf,
  onOpenPaper,
}: {
  changes: LibraryChange[];
  state: LibraryProposal["state"];
  foldersOf: (paperId: string) => string[] | undefined;
  paperOf: (id: string) => PaperRecord | undefined;
  onOpenPaper: (paperId: string) => void;
}) {
  const [all, setAll] = useState(false);
  const first = changes[0];
  if (!first) return null;
  const { action, value } = first;
  const { icon: Icon, say } = ACTIONS[action];
  const count = changes.length;
  const tagging = action === "add_tag" || action === "remove_tag";

  // Once settled, the papers matter less than the outcome, so they fold away.
  const few = state !== "proposed" ? 0 : count > SHOWN + 1 ? SHOWN : count;
  const shown = all ? changes : changes.slice(0, few);

  const known = changes.map((c) => foldersOf(c.paper_id));
  const from = known.every((f) => f !== undefined) ? [...new Set(known.flat())] : null;

  return (
    <div className="px-3 py-2.5">
      <p className="flex items-center gap-2 text-ui text-ink">
        <Icon className="size-4 shrink-0 text-icon" strokeWidth={1.75} aria-hidden />
        {say(count === 1 ? "1 paper" : `${count} papers`)}
      </p>
      <p className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 pl-6 text-ui">
        {action === "move_to_folder" &&
          from &&
          (from.length > 1 ? (
            <Place quiet icon={Folder} path={`${from.length} folders`} />
          ) : (
            <Place quiet icon={from[0] ? Folder : Inbox} path={from[0] ?? "Unfiled"} />
          ))}
        <span className="flex min-w-0 items-center gap-2">
          {action === "move_to_folder" && from && (
            <>
              <ArrowRight className="size-3.5 shrink-0 text-muted" strokeWidth={1.75} aria-hidden />
              <span className="sr-only">to</span>
            </>
          )}
          <Place icon={tagging ? Tag : Folder} path={value} />
        </span>
      </p>
      {shown.length > 0 && (
        <ul className="mt-2 grid grid-cols-[minmax(0,1fr)] pl-4">
          {shown.map((c) => {
            const paper = paperOf(c.paper_id);
            const kind = paper && kindOf(paper);
            const Kind = kind?.icon ?? FileText;
            return (
              <li key={c.paper_id}>
                <button
                  type="button"
                  title={c.title}
                  className="flex h-7 w-full min-w-0 items-center gap-2 rounded-sm px-2 text-left text-caption text-body hover:bg-hover hover:text-ink"
                  onClick={() => onOpenPaper(c.paper_id)}
                >
                  <Kind
                    className="size-3.5 shrink-0"
                    style={{ color: kind?.color }}
                    strokeWidth={1.75}
                    aria-hidden
                  />
                  <span className="min-w-0 flex-1 fade-end">{c.title}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {count > few && (
        <button
          type="button"
          aria-expanded={all}
          className="mt-0.5 ml-4 flex h-7 items-center gap-2 rounded-sm px-2 text-caption text-muted hover:bg-hover hover:text-ink"
          onClick={() => setAll(!all)}
        >
          <ChevronDown
            className={`size-3.5 transition-transform ${all ? "rotate-180" : ""}`}
            strokeWidth={1.75}
            aria-hidden
          />
          {all
            ? few
              ? "Show fewer"
              : "Hide papers"
            : few
              ? `${count - few} more`
              : count === 1
                ? "Show the paper"
                : "Show papers"}
        </button>
      )}
    </div>
  );
}

/** Changes the assistant proposed, made only when the reader applies them. */
export function Proposal({
  answer,
  paperOf,
  onOpenPaper,
  onChange,
}: {
  answer: LibraryAnswer;
  paperOf: (id: string) => PaperRecord | undefined;
  onOpenPaper: (paperId: string) => void;
  onChange: (a: LibraryAnswer) => void;
}) {
  const [busy, setBusy] = useState(false);
  const proposal = answer.proposal;
  if (!proposal) return null;
  const act = async (how: "apply" | "undo") => {
    setBusy(true);
    try {
      const id = answer.id ?? "";
      onChange(await (how === "apply" ? api.applyProposal(id) : api.undoProposal(id)));
      useFiling.getState().changed();
    } catch (err) {
      notify({
        text: `Couldn't ${how === "apply" ? "make" : "undo"} the changes: ${explain(err)}`,
      });
    } finally {
      setBusy(false);
    }
  };
  const state = proposal.state ?? "proposed";
  const foldersOf = (id: string) =>
    state === "proposed" ? paperOf(id)?.collections : proposal.before?.[id]?.collections;
  return (
    <section
      aria-label="Proposed changes"
      className="mt-3 overflow-hidden rounded-md border border-line-strong bg-surface"
    >
      <div
        className={`divide-y divide-line transition-opacity ${state === "undone" ? "opacity-60" : ""}`}
      >
        {groupsOf(proposal.changes).map((changes) => (
          <Group
            key={`${state}:${changes[0]?.action}:${changes[0]?.value}`}
            changes={changes}
            state={state}
            foldersOf={foldersOf}
            paperOf={paperOf}
            onOpenPaper={onOpenPaper}
          />
        ))}
      </div>
      <div className="flex min-h-10 items-center gap-2 border-t border-line bg-subtle py-1.5 pr-1.5 pl-3 text-caption text-muted">
        <span role="status" className="flex min-w-0 flex-1 items-center gap-1.5">
          {state === "applied" && (
            <Check className="size-3.5 shrink-0 text-success" strokeWidth={2} aria-hidden />
          )}
          {state === "undone" && (
            <Undo2 className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
          )}
          {
            {
              proposed: "Nothing changes until you apply it.",
              applied: "Changes made",
              undone: "Changes undone",
            }[state]
          }
        </span>
        {state === "proposed" && (
          <Button variant="primary" size="sm" loading={busy} onClick={() => void act("apply")}>
            Apply
          </Button>
        )}
        {state === "applied" && (
          <Button variant="ghost" size="sm" loading={busy} onClick={() => void act("undo")}>
            Undo
          </Button>
        )}
      </div>
    </section>
  );
}
