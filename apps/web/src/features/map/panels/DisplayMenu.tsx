"use client";

import {
  BatteryMedium,
  BookOpen,
  Check,
  CircleHelp,
  GraduationCap,
  Grip,
  type LucideIcon,
  PanelBottom,
  PanelRight,
  SlidersHorizontal,
  Sprout,
} from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { Menu } from "@/components/Menu";
import { Kbd } from "@/components/ui/Kbd";
import { Dots } from "@/components/ui/Loading";
import { lensKey, useLens, WORDINGS, type Wording } from "@/features/map/lens/store";
import { useMap, useMapStore } from "@/features/map/store";

const WORDING_ICON: Record<Wording, LucideIcon> = {
  newcomer: Sprout,
  map: BookOpen,
  expert: GraduationCap,
};

const Turning = (() => <Dots />) as unknown as LucideIcon;

const Heading = ({ children }: { children: ReactNode }) => (
  <p className="px-2.5 pt-1.5 pb-1 text-caption text-muted">{children}</p>
);

function Choice({
  icon: Icon,
  on,
  about,
  shortcut,
  children,
  className,
  ...rest
}: ComponentProps<"button"> & {
  icon: LucideIcon;
  on: boolean;
  about?: string;
  shortcut?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-keyshortcuts={shortcut}
      className={`${className} ${about ? "min-h-12 py-1" : ""}`}
      {...rest}
    >
      <Icon
        className={`size-4 shrink-0 text-icon ${about ? "mt-0.5 self-start" : ""}`}
        strokeWidth={1.75}
        aria-hidden
      />
      <span className="grid min-w-0 flex-1">
        <span>{children}</span>
        {about && <span className="text-caption text-muted">{about}</span>}
      </span>
      {on ? (
        <Check className="size-4 shrink-0 text-accent" aria-hidden />
      ) : (
        shortcut && <Kbd>{shortcut}</Kbd>
      )}
    </button>
  );
}

/** How the map looks: its wording, and what is shown on and around it. */
export function DisplayMenu({
  paperId,
  version,
  details,
}: {
  paperId?: string;
  version?: number | null;
  /** Where the details drawer opens, or null when details live in their own panel. */
  details: "side" | "below" | null;
}) {
  const map = useMapStore();
  const memory = useMap((s) => s.memory);
  const dots = useMap((s) => s.dots);
  const keyOpen = useMap((s) => s.panel === "key");
  const detailsOpen = useMap((s) => s.detailsOpen);
  const wording = useLens((s) => s.wording);
  const worded = paperId !== undefined && version != null;
  const making = useLens(
    (s) => worded && wording !== "map" && s.byMap[lensKey(paperId, wording, version)] === "making",
  );
  return (
    <Menu
      label={making ? "Display: rewording the map" : "Display"}
      icon={making ? Turning : SlidersHorizontal}
    >
      {(item) => (
        <>
          {worded && (
            <>
              <Heading>Wording</Heading>
              {WORDINGS.map((w) => (
                <Choice
                  key={w.id}
                  className={item}
                  icon={WORDING_ICON[w.id]}
                  on={wording === w.id}
                  about={w.about}
                  onClick={() => useLens.getState().setWording(w.id)}
                >
                  {w.label}
                </Choice>
              ))}
              <div className="my-1 border-t border-line" />
            </>
          )}
          <Heading>Show</Heading>
          {paperId && (
            <Choice
              className={item}
              icon={BatteryMedium}
              about="Fades topics you're forgetting"
              on={memory}
              onClick={() => map.getState().setMemory(!memory)}
            >
              Recall strength
            </Choice>
          )}
          <Choice
            className={item}
            icon={CircleHelp}
            on={keyOpen}
            aria-controls="map-key"
            onClick={() => map.getState().setPanel(keyOpen ? null : "key")}
          >
            Key
          </Choice>
          <Choice
            className={item}
            icon={Grip}
            on={dots}
            onClick={() => map.getState().setDots(!dots)}
          >
            Dot grid
          </Choice>
          {details && (
            <Choice
              className={item}
              icon={details === "below" ? PanelBottom : PanelRight}
              on={detailsOpen}
              shortcut="I"
              onClick={() => map.getState().setDetails(!detailsOpen)}
            >
              Details
            </Choice>
          )}
        </>
      )}
    </Menu>
  );
}
