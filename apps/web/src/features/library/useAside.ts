"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/api";
import type { DuplicateGroup, PaperRecord } from "@/types/library";

/** The trash and the duplicates, fetched again whenever the papers they depend on change. */
export function useAside(papers: PaperRecord[] | null) {
  const [trash, setTrash] = useState<PaperRecord[] | null>(null);
  const [groups, setGroups] = useState<DuplicateGroup[] | null>(null);
  const latest = useRef(0);
  const refresh = useCallback(() => {
    const turn = ++latest.current;
    const put =
      <T>(set: (found: T) => void) =>
      (found: T) =>
        turn === latest.current && set(found);
    api.trash().then(put(setTrash), () => {});
    api.duplicates().then(put(setGroups), () => {});
  }, []);
  const signature = useMemo(
    () =>
      papers
        ?.map((p) => [p.id, p.title, p.arxiv_id, p.doi, p.authors, p.graph_version].join("\t"))
        .sort()
        .join("\n"),
    [papers],
  );
  useEffect(() => {
    if (signature !== undefined) refresh();
  }, [signature, refresh]);
  return { trash, groups, refresh };
}
