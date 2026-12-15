"use client";

import { Check, LoaderCircle, type LucideIcon, WholeWord } from "lucide-react";
import { Menu } from "@/components/Menu";
import { lensKey, useLens, WORDINGS } from "@/features/map/lens/store";

const Turning = ((props: React.ComponentProps<LucideIcon>) => (
  <LoaderCircle {...props} className={`${props.className ?? ""} animate-spin`} />
)) as LucideIcon;

/** How the map's topics are worded: as built, in plain words, or in the field's terms. */
export function WordingMenu({ paperId, version }: { paperId: string; version: number }) {
  const wording = useLens((s) => s.wording);
  const making = useLens(
    (s) => wording !== "map" && s.byMap[lensKey(paperId, wording, version)] === "making",
  );
  return (
    <Menu label={making ? "Rewording the map…" : "Wording"} icon={making ? Turning : WholeWord}>
      {(item) =>
        WORDINGS.map((w) => (
          <button
            key={w.id}
            type="button"
            aria-pressed={wording === w.id}
            className={`${item} min-h-12 py-1`}
            onClick={() => useLens.getState().setWording(w.id)}
          >
            <span className="grid min-w-0 flex-1">
              <span>{w.label}</span>
              <span className="text-caption text-muted">{w.about}</span>
            </span>
            {wording === w.id && <Check className="size-4 shrink-0 text-accent" aria-hidden />}
          </button>
        ))
      }
    </Menu>
  );
}
