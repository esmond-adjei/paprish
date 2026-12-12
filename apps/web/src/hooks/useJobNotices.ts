"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { api } from "@/lib/api";
import { notify } from "@/stores/notices";
import type { PaperRecord } from "@/types/library";
import { usePoll } from "./usePoll";

const mapping = (p: PaperRecord) => p.status === "extracting" || p.status === "verifying";

/** Says when a map finishes or fails, unless that paper is the one on screen. */
export function useJobNotices() {
  const path = usePathname();
  const router = useRouter();
  const papers = usePoll(api.papers, (list) => (list?.some(mapping) ? 2000 : 15000));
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
      if (p.status === "ready") notify({ text: `Map ready: ${p.title}`, action: open });
      else if (p.status === "failed" && p.error !== "Stopped")
        notify({ text: `The map could not be built: ${p.title}`, action: open });
    }
    before.current = new Map(papers.data.map((p) => [p.id, p.status]));
  }, [papers.data, router]);
}
