"use client";

import { useRouter } from "next/navigation";
import { Daily } from "@/features/study/Daily";
import { useJump } from "@/stores/jump";

export function DailyFive() {
  const router = useRouter();
  return (
    <Daily
      onOpen={(paperId, spans) => {
        useJump.getState().go(
          paperId,
          spans.flatMap((s) => s.bboxes ?? []),
        );
        router.push(`/p/${paperId}`);
      }}
    />
  );
}
