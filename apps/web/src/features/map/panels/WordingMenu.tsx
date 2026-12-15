"use client";

import {
  BookOpen,
  Check,
  GraduationCap,
  LoaderCircle,
  type LucideIcon,
  Sprout,
} from "lucide-react";
import { Menu } from "@/components/Menu";
import { lensKey, useLens, WORDINGS, type Wording } from "@/features/map/lens/store";

const ICONS: Record<Wording, LucideIcon> = {
  newcomer: Sprout,
  map: BookOpen,
  expert: GraduationCap,
};

const Turning = ((props: React.ComponentProps<LucideIcon>) => (
  <LoaderCircle {...props} className={`${props.className ?? ""} animate-spin`} />
)) as LucideIcon;

/** How the map's topics are worded: for a newcomer, as built, or in the field's terms. */
export function WordingMenu({ paperId, version }: { paperId: string; version: number }) {
  const wording = useLens((s) => s.wording);
  const making = useLens(
    (s) => wording !== "map" && s.byMap[lensKey(paperId, wording, version)] === "making",
  );
  const chosen = WORDINGS.find((w) => w.id === wording);
  return (
    <Menu
      label={making ? "Rewording the map…" : `Wording: ${chosen?.label ?? "Standard"}`}
      icon={making ? Turning : ICONS[wording]}
    >
      {(item) =>
        WORDINGS.map((w) => {
          const Icon = ICONS[w.id];
          return (
            <button
              key={w.id}
              type="button"
              aria-pressed={wording === w.id}
              className={`${item} min-h-12 py-1`}
              onClick={() => useLens.getState().setWording(w.id)}
            >
              <Icon
                className="size-4 shrink-0 self-start mt-0.5 text-icon"
                strokeWidth={1.75}
                aria-hidden
              />
              <span className="grid min-w-0 flex-1">
                <span>{w.label}</span>
                <span className="text-caption text-muted">{w.about}</span>
              </span>
              {wording === w.id && <Check className="size-4 shrink-0 text-accent" aria-hidden />}
            </button>
          );
        })
      }
    </Menu>
  );
}
