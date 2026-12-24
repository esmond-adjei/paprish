import { useEffect, useState } from "react";

export interface ReadTo {
  page: number;
  of: number;
}

const key = (id: string) => `paprish.read.${id}`;

/** The furthest page reached in a paper, kept in this browser. */
export function readTo(id: string, pages?: number | null): ReadTo | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const saved = JSON.parse(localStorage.getItem(key(id)) ?? "null") as ReadTo | null;
    if (saved && saved.page > 0 && saved.of > 0) return saved;
  } catch {}
  // Papers read before this was kept still have their scroll place.
  const place = Number(localStorage.getItem(`paprish.place.${id}`));
  if (!pages || !place) return null;
  return { page: Math.min(pages, Math.floor(place * pages) + 1), of: pages };
}

// Browsers send `storage` events only to other windows.
const watchers = new Set<(id: string) => void>();

export function noteRead(id: string, page: number, of: number) {
  const before = readTo(id);
  if (before && before.page >= page && before.of === of) return;
  localStorage.setItem(key(id), JSON.stringify({ page: Math.max(page, before?.page ?? 0), of }));
  for (const tell of watchers) tell(id);
}

/** Read after mount, so the server's render and the first client render agree. */
export function useReadTo(id: string, pages?: number | null): ReadTo | null {
  const [value, setValue] = useState<ReadTo | null>(null);
  useEffect(() => {
    setValue(readTo(id, pages));
    const changed = (e: StorageEvent) => e.key === key(id) && setValue(readTo(id, pages));
    const noted = (paper: string) => paper === id && setValue(readTo(id, pages));
    window.addEventListener("storage", changed);
    watchers.add(noted);
    return () => {
      window.removeEventListener("storage", changed);
      watchers.delete(noted);
    };
  }, [id, pages]);
  return value;
}
