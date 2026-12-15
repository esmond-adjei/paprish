"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { api, isBusy } from "@/lib/api";
import { notify } from "@/stores/notices";
import type { PaperRecord } from "@/types/library";
import { usePoll } from "./usePoll";

/** Says when a map finishes or fails, unless that paper is the one on screen; returns the papers it watches. */
export function useJobNotices() {
  const path = usePathname();
  const router = useRouter();
  // Quick while work runs, so the status bar moves; otherwise slow enough to cost nothing.
  const papers = usePoll(api.papers, (list) => (list?.some(isBusy) ? 2000 : 5000));
  const before = useRef(new Map<string, PaperRecord["status"]>());
  const here = useRef(path);
  here.current = path;

  useEffect(() => {
    if (!papers.data) return;
    const was = before.current;
    for (const p of papers.data) {
      const prior = was.get(p.id);
      if (!prior || prior === p.status || !(prior === "extracting" || prior === "verifying"))
        continue;
      if (here.current === `/p/${p.id}`) continue;
      const open = { label: "Open", run: () => router.push(`/p/${p.id}`) };
      if (p.status === "ready")
        notify({ text: `Map ready: ${p.title}`, action: open, later: true });
      else if (p.status === "failed" && p.error !== "Stopped")
        notify({ text: `The map could not be built: ${p.title}`, action: open, later: true });
    }
    before.current = new Map(papers.data.map((p) => [p.id, p.status]));
  }, [papers.data, router]);
  return papers.data;
}
