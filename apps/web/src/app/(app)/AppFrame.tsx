"use client";

import { Settings } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { memo, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Wordmark } from "@/components/Logo";
import { TabActionsSlot, TabActive } from "@/components/TabActions";
import { ThemeButton } from "@/components/ThemeButton";
import { UpdateButton } from "@/components/UpdateButton";
import { IconButton } from "@/components/ui/IconButton";
import { Notices } from "@/components/ui/Notices";
import { Pane, useStoredWidth } from "@/components/ui/Pane";
import { TabBar, type TabItem } from "@/components/ui/TabBar";
import { LibraryChat } from "@/components/ui/WindowIcons";
import { AskLibrary } from "@/features/library/AskLibrary";
import { kindOf } from "@/features/library/kinds";
import { LibraryPage } from "@/features/library/LibraryPage";
import { useLens } from "@/features/map/lens/store";
import { NO_DRAG, useDesktopBar } from "@/hooks/useDesktopBar";
import { useJobNotices } from "@/hooks/useJobNotices";
import { useTheme } from "@/hooks/useTheme";
import { savedDensity, useDensity } from "@/stores/density";
import { useFocus } from "@/stores/focus";
import { useJump } from "@/stores/jump";
import { useLook } from "@/stores/look";
import { useReading } from "@/stores/reading";
import { useTabs } from "@/stores/tabs";
import { useVoice } from "@/stores/voice";
import type { LibraryCitation } from "@/types/library";
import { DailyFive } from "./DailyFive";
import { PaperPage } from "./p/[id]/PaperPage";
import { StatusBar } from "./StatusBar";

// A tab switch re-renders the frame; kept papers that did not change should not render with it.
const KeptPaper = memo(PaperPage);
const KeptLibrary = memo(LibraryPage);
const DAILY = <DailyFive />;

const LIBRARY = "/";
// Each kept paper holds a WebGL canvas, and browsers allow only a handful at once.
const KEEP = 5;
const SETTINGS = "/settings";

/** The window: a bar with the wordmark that opens the library, open papers and the open tab's actions, above the page. */
export function AppFrame({ children }: { children: ReactNode }) {
  const palette = useTheme();
  const [bar, setBar] = useState<HTMLElement | null>(null);
  const barStyle = useDesktopBar(bar, palette);
  const watched = useJobNotices();
  const path = usePathname();
  const router = useRouter();
  const papers = useTabs((s) => s.papers);
  const rounds = useTabs((s) => s.rounds);
  const density = useDensity((s) => s.density);
  const playing = useVoice((s) =>
    s.reading && s.status !== "idle" && s.status !== "paused" ? s.readingPaper : null,
  );
  const beforeSettings = useRef(LIBRARY);
  useEffect(() => {
    if (path !== SETTINGS) beforeSettings.current = path;
  }, [path]);
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  // A kept page shows on the click; the route catches up behind it.
  const [aim, setAim] = useState<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: any new route ends the wait
  useEffect(() => setAim(null), [path]);
  const shown = aim ?? path;
  const current = shown.startsWith("/p/") ? decodeURIComponent(shown.slice(3)) : null;
  const go = (to: string) => {
    setAim(to !== path && (to === LIBRARY || to.startsWith("/p/")) ? to : null);
    router.push(to as "/");
  };
  const [recent, setRecent] = useState<string[]>([]);
  // Most recent first; a paper stays mounted while its tab is open, so switching back is instant.
  const kept = [...new Set([...(current ? [current] : []), ...recent])]
    .filter((id) => id === current || papers.some((p) => p.id === id))
    .slice(0, KEEP);
  const keptKey = kept.join(" ");
  const onLibrary = shown === LIBRARY;
  const [asking, setAsking] = useState(false);
  const [asked, setAsked] = useState(false);
  const [askWidth, setAskWidth] = useStoredWidth("ask", 368);
  const openAt = (c: LibraryCitation) => {
    useJump.getState().go(c.paper_id, c.bboxes ?? []);
    go(`/p/${c.paper_id}`);
  };
  const toggleAsk = () => {
    setAsked(true);
    setAsking((a) => !a);
  };
  const [libraryKept, setLibraryKept] = useState(onLibrary);
  useEffect(() => {
    if (onLibrary) setLibraryKept(true);
  }, [onLibrary]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: keptKey stands for kept
  useEffect(() => {
    setRecent((r) => (r.join(" ") === keptKey ? r : kept));
  }, [keptKey]);

  useEffect(() => {
    useTabs.getState().load();
    useDensity.setState({ density: savedDensity() });
    useLook.getState().load();
    useLens.getState().load();
    useVoice.getState().restore();
    useReading.getState().restore();
    useFocus.getState().restore();
  }, []);
  useEffect(() => {
    document.documentElement.dataset.density = density;
  }, [density]);

  const tabs: TabItem[] = papers.map((p) => ({
    id: `/p/${p.id}`,
    label: p.title,
    icon: kindOf(p).icon,
    color: kindOf(p).color,
    closable: true,
    playing: p.id === playing,
  }));
  const active = tabs.some((t) => t.id === shown) ? shown : "";

  const close = (id: string) => {
    const at = tabs.findIndex((t) => t.id === id);
    useTabs.getState().close(id.slice(3));
    if (id === active) go(tabs[at - 1]?.id ?? LIBRARY);
  };

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-page">
      <header
        ref={setBar}
        style={barStyle}
        className={`relative z-(--layer-bar) flex h-10 shrink-0 items-stretch border-b border-line bg-subtle ${barStyle ? NO_DRAG : ""}`}
      >
        <div className="flex shrink-0 items-center pl-1.5">
          <Link
            href="/"
            onClick={() => setAim(path === LIBRARY ? null : LIBRARY)}
            aria-current={onLibrary ? "page" : undefined}
            className="flex h-control items-center rounded-sm px-2 text-reading text-ink no-underline transition-colors hover:bg-hover aria-[current=page]:text-accent aria-[current=page]:hover:bg-transparent"
          >
            <Wordmark />
          </Link>
        </div>
        {tabs.length > 0 ? (
          <TabBar
            label="Open tabs"
            tabs={tabs}
            active={active}
            onSelect={go}
            onClose={close}
            onMove={(id, to) => useTabs.getState().move(id.slice(3), to)}
          />
        ) : (
          <div className="flex-1" />
        )}
        <div ref={setSlot} className="ml-auto flex shrink-0 items-center gap-1 pl-4 max-sm:pl-1" />
        <div className="flex shrink-0 items-center gap-1 pr-2 pl-1">
          <UpdateButton />
          <IconButton
            icon={LibraryChat}
            label="Library Agent"
            pressed={asking}
            onClick={toggleAsk}
          />
          <span className="contents max-sm:hidden">
            <ThemeButton />
          </span>
          <IconButton
            icon={Settings}
            label="Settings"
            aria-current={path === SETTINGS ? "page" : undefined}
            className="aria-[current=page]:bg-active aria-[current=page]:text-ink"
            onClick={() => go(path === SETTINGS ? beforeSettings.current : SETTINGS)}
          />
        </div>
      </header>
      <TabActionsSlot value={slot}>
        <div className="flex min-h-0 flex-1">
          <div className="relative min-w-0 flex-1">
            {/* A page fades in when first drawn, so the moments while it loads read as one soft change. */}
            {path === LIBRARY || path.startsWith("/p/") ? (
              children
            ) : (
              <div key={path} className={`page-enter absolute inset-0 ${aim ? "hidden" : ""}`}>
                {children}
              </div>
            )}
            {(libraryKept || onLibrary) && (
              <Kept name="library" on={onLibrary}>
                <KeptLibrary daily={DAILY} />
              </Kept>
            )}
            {/* Sorted so a paper never moves in the tree, which would remount it. */}
            {[...kept].sort().map((id) => (
              <Kept key={id} name={id} on={id === current}>
                <KeptPaper key={rounds[id] ?? 0} id={id} />
              </Kept>
            ))}
          </div>
          <Pane
            label="the library chat"
            width={askWidth}
            onWidth={setAskWidth}
            min={300}
            max={640}
            edge="left"
            open={asking}
          >
            {asked && (
              <AskLibrary
                open={asking}
                onClose={() => setAsking(false)}
                onOpen={openAt}
                onOpenPaper={(id) => go(`/p/${id}`)}
              />
            )}
          </Pane>
        </div>
      </TabActionsSlot>
      <StatusBar papers={watched ?? null} current={current} onOpen={(id) => go(`/p/${id}`)} />
      <Notices />
    </div>
  );
}

/** A page that stays mounted behind other tabs and fades in when its tab is picked again. */
function Kept({ name, on, children }: { name: string; on: boolean; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const seen = useRef(on);
  useLayoutEffect(() => {
    if (!on) return;
    if (seen.current && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      root.current?.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 140,
        easing: "ease-out",
      });
    }
    seen.current = true;
  }, [on]);
  return (
    <div
      ref={root}
      data-page={name}
      inert={!on}
      // content-visibility, not visibility: dockview forces its views visible, which would show through.
      className={`page-enter absolute inset-0 ${on ? "z-1" : "[content-visibility:hidden]"}`}
    >
      <TabActive value={on}>{children}</TabActive>
    </div>
  );
}
