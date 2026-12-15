import { create } from "zustand";
import { api, explain } from "@/lib/api";
import { notify } from "@/stores/notices";
import type { AddedTopic, MapEdit, MapEditIn } from "@/types/library";
import type { Node } from "@/types/papergraph";

export type Change = Partial<Pick<MapEditIn, "label" | "importance" | "hidden" | "note">>;

interface Edits {
  byPaper: Record<string, MapEdit[]>;
  load: (paperId: string) => Promise<void>;
  /** Saves at once on screen; a failed save puts the topic back and says why. */
  change: (paperId: string, node: Node, change: Change, landed?: MapEdit) => Promise<void>;
  reset: (paperId: string, nodeId: string) => Promise<void>;
  /** Puts a new topic on the map, hung where its sentences are. */
  add: (paperId: string, nodeId: string, topic: AddedTopic) => Promise<void>;
}

const EMPTY: MapEdit[] = [];

const blank = (e: MapEditIn) =>
  !e.label && e.importance == null && !e.hidden && !(e.note ?? "").trim();

export const useEdits = create<Edits>((set, get) => {
  const of = (paperId: string) => get().byPaper[paperId] ?? EMPTY;
  const swap = (paperId: string, nodeId: string, next: MapEdit | null) =>
    set((s) => ({
      byPaper: {
        ...s.byPaper,
        [paperId]: [
          ...(s.byPaper[paperId] ?? EMPTY).filter((e) => e.node_id !== nodeId),
          ...(next ? [next] : []),
        ],
      },
    }));
  return {
    byPaper: {},
    load: async (paperId) => {
      try {
        const edits = await api.edits(paperId);
        set((s) => ({ byPaper: { ...s.byPaper, [paperId]: edits } }));
      } catch {
        // A map without edits still reads; the next change tries the server again.
      }
    },
    change: async (paperId, node, change, landed) => {
      const key = landed?.node_id ?? node.id;
      const before = of(paperId).find((e) => e.node_id === key) ?? null;
      const body: MapEditIn = {
        label: before?.label ?? null,
        importance: before?.importance ?? null,
        hidden: before?.hidden ?? false,
        note: before?.note ?? "",
        anchor_type: before?.anchor_type ?? node.type,
        // The built name, so a rename never loses the topic after a rebuild.
        anchor_label: before?.anchor_label ?? node.label,
        anchor_sentences:
          before?.anchor_sentences ?? (node.spans ?? []).flatMap((s) => s.sentence_ids ?? []),
        ...change,
      };
      if (body.label?.trim() === body.anchor_label) body.label = null;
      const empty = blank(body);
      swap(
        paperId,
        key,
        empty
          ? null
          : { ...body, paper_id: paperId, node_id: key, updated_at: new Date().toISOString() },
      );
      try {
        if (!empty) swap(paperId, key, await api.putEdit(paperId, key, body));
        else if (before) await api.removeEdit(paperId, key);
      } catch (e) {
        swap(paperId, key, before);
        notify({ text: `Could not save the change: ${explain(e)}` });
      }
    },
    add: async (paperId, nodeId, topic) => {
      const body: MapEditIn = {
        anchor_type: "",
        anchor_label: "",
        anchor_sentences: (topic.spans ?? []).flatMap((s) => s.sentence_ids ?? []),
        added: topic,
      };
      swap(paperId, nodeId, { ...body, paper_id: paperId, node_id: nodeId, updated_at: "" });
      try {
        swap(paperId, nodeId, await api.putEdit(paperId, nodeId, body));
      } catch (e) {
        swap(paperId, nodeId, null);
        notify({ text: `Could not add it to the map: ${explain(e)}` });
      }
    },
    reset: async (paperId, nodeId) => {
      const before = of(paperId).find((e) => e.node_id === nodeId) ?? null;
      swap(paperId, nodeId, null);
      try {
        await api.removeEdit(paperId, nodeId);
      } catch (e) {
        swap(paperId, nodeId, before);
        notify({ text: `Could not undo the change: ${explain(e)}` });
      }
    },
  };
});

export const editsFor = (paperId: string) => (s: Edits) => s.byPaper[paperId] ?? EMPTY;
