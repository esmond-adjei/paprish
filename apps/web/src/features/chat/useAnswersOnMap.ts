import { useMemo } from "react";
import { editsFor, useEdits } from "@/stores/edits";
import { notify } from "@/stores/notices";
import type { ChatMessage } from "@/types/library";
import { noteText } from "./answer";

const nodeOf = (answer: ChatMessage) => `yours-${answer.id}`;

/** Chat answers the reader put on the map as topics of their own, and a toggle for each. */
export function useAnswersOnMap(paperId: string) {
  const edits = useEdits(editsFor(paperId));
  const placed = useMemo(
    () => new Set(edits.filter((e) => e.added).map((e) => e.node_id)),
    [edits],
  );

  const toggle = (answer: ChatMessage, question: ChatMessage | undefined) => {
    const nodeId = nodeOf(answer);
    const store = useEdits.getState();
    if (placed.has(nodeId)) {
      void store.reset(paperId, nodeId);
      return;
    }
    const asked = question?.role === "user" ? question.content.trim() : "";
    void store.add(paperId, nodeId, {
      label: (asked || "An answer from the chat").slice(0, 300),
      summary: noteText(
        answer.content,
        new Map((answer.citations ?? []).map((c) => [c.sentence_id, c])),
      ).slice(0, 8000),
      spans: (answer.citations ?? []).map((c) => ({
        quote: c.quote,
        page: c.page,
        sentence_ids: [c.sentence_id],
        bboxes: c.bboxes,
      })),
    });
    notify({
      text: "Added to the map.",
      action: { label: "Undo", run: () => void useEdits.getState().reset(paperId, nodeId) },
    });
  };

  return { isOnMap: (answer: ChatMessage) => placed.has(nodeOf(answer)), toggle };
}
