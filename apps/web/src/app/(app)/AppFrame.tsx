"use client";

import { Library, Settings } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";
import { Wordmark } from "@/components/Logo";
import { TabActionsSlot, TabActive } from "@/components/TabActions";
import { ThemeButton } from "@/components/ThemeButton";
import { IconButton } from "@/components/ui/IconButton";
import { Notices } from "@/components/ui/Notices";
import { TabBar, type TabItem } from "@/components/ui/TabBar";
import { kindOf } from "@/features/library/kinds";
import { LibraryPage } from "@/features/library/LibraryPage";
import { useJobNotices } from "@/hooks/useJobNotices";
import { useTheme } from "@/hooks/useTheme";
import { savedDensity, useDensity } from "@/stores/density";
import { useTabs } from "@/stores/tabs";
import { useVoice } from "@/stores/voice";
import { PaperPage } from "./p/[id]/PaperPage";

const LIBRARY = "/";
// Each kept paper holds a WebGL canvas, and browsers allow only a handful at once.
const KEEP = 5;
const SETTINGS = "/settings";

/** The window: a bar with the library tab, open papers and the open tab's actions, above the page. */
export function AppFrame({ children }: { children: ReactNode }) {
  useTheme();
  useJobNotices();
  const path = usePathname();
  const router = useRouter();
  const papers = useTabs((s) => s.papers);
  const density = useDensity((s) => s.density);
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const current = path.startsWith("/p/") ? decodeURIComponent(path.slice(3)) : null;
  const [recent, setRecent] = useState<string[]>([]);
  // Most recent first; a paper stays mounted while its tab is open, so switching back is instant.
  const kept = [...new Set([...(current ? [current] : []), ...recent])]
    .filter((id) => id === current || papers.some((p) => p.id === id))
    .slice(0, KEEP);
  const keptKey = kept.join(" ");
  const onLibrary = path === LIBRARY;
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
    useVoice.getState().restore();
  }, []);
  useEffect(() => {
    document.documentElement.dataset.density = density;
  }, [density]);

  const tabs: TabItem[] = [
    { id: LIBRARY, label: "Library", icon: Library },
    ...papers.map((p) => ({
      id: `/p/${p.id}`,
      label: p.title,
      icon: kindOf(p).icon,
      closable: true,
    })),
    ...(path === SETTINGS
      ? [{ id: SETTINGS, label: "Settings", icon: Settings, closable: true }]
      : []),
  ];
  const active = tabs.some((t) => t.id === path) ? path : path.startsWith("/p/") ? "" : LIBRARY;

  const close = (id: string) => {
    const at = tabs.findIndex((t) => t.id === id);
    if (id.startsWith("/p/")) useTabs.getState().close(id.slice(3));
    if (id === active) router.push((tabs[at - 1]?.id ?? LIBRARY) as "/");
  };

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-page">
      <header className="relative z-(--layer-bar) flex h-10 shrink-0 items-stretch border-b border-line bg-subtle">
        <Link
          href="/"
          className="flex items-center px-3.5 text-reading text-ink no-underline hover:opacity-80"
        >
          <Wordmark />
        </Link>
        <TabBar
          label="Open tabs"
          tabs={tabs}
          active={active}
          onSelect={(id) => router.push(id as "/")}
          onClose={close}
        />
        <div ref={setSlot} className="ml-auto flex shrink-0 items-center gap-1 pl-4" />
        <div className="flex shrink-0 items-center gap-1 pr-2 pl-1">
          <IconButton
            icon={Settings}
            label="Settings"
            aria-current={path === SETTINGS ? "page" : undefined}
            onClick={() => router.push(SETTINGS as "/")}
          />
          <ThemeButton />
        </div>
      </header>
      <TabActionsSlot value={slot}>
        <div className="relative min-h-0 flex-1">
          {/* A page fades in when first drawn, so the moments while it loads read as one soft change. */}
          {current || onLibrary ? (
            children
          ) : (
            <div key={path} className="page-enter absolute inset-0">
              {children}
            </div>
          )}
          {(libraryKept || onLibrary) && (
            <div
              inert={!onLibrary}
              className={`page-enter absolute inset-0 ${onLibrary ? "z-1" : "[content-visibility:hidden]"}`}
            >
              <TabActive value={onLibrary}>
                <LibraryPage />
              </TabActive>
            </div>
          )}
          {/* Sorted so a paper never moves in the tree, which would remount it. */}
          {[...kept].sort().map((id) => (
            <div
              key={id}
              inert={id !== current}
              // content-visibility, not visibility: dockview forces its views visible, which would show through.
              className={`page-enter absolute inset-0 ${id === current ? "z-1" : "[content-visibility:hidden]"}`}
            >
              <TabActive value={id === current}>
                <PaperPage id={id} />
              </TabActive>
            </div>
          ))}
        </div>
      </TabActionsSlot>
      <Notices />
    </div>
  );
}
