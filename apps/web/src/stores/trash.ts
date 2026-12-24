import { create } from "zustand";
import { api, explain } from "@/lib/api";
import { useFiling } from "./filing";
import { notify } from "./notices";
import { useTabs } from "./tabs";

interface Trash {
  /** Papers on their way to the trash, hidden before the server's list says so. */
  hidden: ReadonlySet<string>;
  trash: (papers: { id: string; title: string }[]) => void;
  /** Takes the papers out of the trash; true when it worked. */
  restore: (ids: string[]) => Promise<boolean>;
  /** Lets go of hidden papers the server no longer lists, so one restored later shows again. */
  settle: (listed: ReadonlySet<string>) => void;
}

const without = (hidden: ReadonlySet<string>, ids: string[]) =>
  new Set([...hidden].filter((id) => !ids.includes(id)));

export const useTrash = create<Trash>((set, get) => ({
  hidden: new Set(),
  trash: (papers) => {
    const ids = papers.map((p) => p.id);
    set((s) => ({ hidden: new Set([...s.hidden, ...ids]) }));
    for (const id of ids) useTabs.getState().close(id);
    const sent = Promise.allSettled(ids.map((id) => api.remove(id))).then((results) => {
      const failed = ids.filter((_, i) => results[i]?.status === "rejected");
      const first = results.find((r) => r.status === "rejected");
      if (first) {
        set((s) => ({ hidden: without(s.hidden, failed) }));
        notify({ text: `Couldn't delete: ${explain(first.reason)}` });
      }
      useFiling.getState().changed();
      return ids.filter((id) => !failed.includes(id));
    });
    notify({
      text: `Moved ${papers.length === 1 ? papers[0]?.title : `${papers.length} papers`} to Trash`,
      ms: 8000,
      action: { label: "Undo", run: async () => void get().restore(await sent) },
    });
  },
  restore: async (ids) => {
    const failures: unknown[] = [];
    for (const id of ids) await api.restore(id).catch((e) => failures.push(e));
    set((s) => ({ hidden: without(s.hidden, ids) }));
    useFiling.getState().changed();
    if (failures.length) {
      const what = ids.length > 1 ? ` ${failures.length} of ${ids.length} papers` : "";
      notify({ text: `Couldn't restore${what}: ${explain(failures[0])}` });
    }
    return !failures.length;
  },
  settle: (listed) => {
    const gone = [...get().hidden].filter((id) => !listed.has(id));
    if (gone.length) set((s) => ({ hidden: without(s.hidden, gone) }));
  },
}));
