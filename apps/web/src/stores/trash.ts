import { create } from "zustand";
import { api, explain } from "@/lib/api";
import { notify } from "./notices";
import { useTabs } from "./tabs";

interface Trash {
  /** Papers deleted or waiting to be, hidden from every list. */
  hidden: ReadonlySet<string>;
  trash: (papers: { id: string; title: string }[]) => void;
}

const waiting = new Set<string>();

const show = (ids: string[]) =>
  useTrash.setState((s) => {
    const hidden = new Set(s.hidden);
    for (const id of ids) hidden.delete(id);
    return { hidden };
  });

async function commit(ids: string[], closing = false) {
  const due = ids.filter((id) => waiting.delete(id));
  const results = await Promise.allSettled(due.map((id) => api.remove(id, closing)));
  const failed = due.filter((_, i) => results[i]?.status === "rejected");
  const first = results.find((r) => r.status === "rejected");
  if (!failed.length || !first || first.status !== "rejected") return;
  show(failed);
  notify({ text: `Could not delete: ${explain(first.reason)}` });
}

/** Deleting hides papers at once; the server forgets them when the undo notice goes away. */
export const useTrash = create<Trash>((set) => ({
  hidden: new Set(),
  trash: (papers) => {
    const ids = papers.map((p) => p.id);
    set((s) => ({ hidden: new Set([...s.hidden, ...ids]) }));
    for (const id of ids) {
      waiting.add(id);
      useTabs.getState().close(id);
    }
    notify({
      text: papers.length === 1 ? `Deleted ${papers[0]?.title}` : `Deleted ${papers.length} papers`,
      ms: 8000,
      action: {
        label: "Undo",
        run: () => {
          for (const id of ids) waiting.delete(id);
          show(ids);
        },
      },
      onClose: () => void commit(ids),
    });
  },
}));

if (typeof window !== "undefined")
  window.addEventListener("pagehide", () => {
    if (waiting.size) void commit([...waiting], true);
  });
