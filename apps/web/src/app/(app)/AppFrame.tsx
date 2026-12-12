"use client";

import { FileText, Library, Settings } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";
import { TabActionsSlot } from "@/components/TabActions";
import { ThemeButton } from "@/components/ThemeButton";
import { Notices } from "@/components/ui/Notices";
import { TabBar, type TabItem } from "@/components/ui/TabBar";
import { useJobNotices } from "@/hooks/useJobNotices";
import { useTheme } from "@/hooks/useTheme";
import { savedDensity, useDensity } from "@/stores/density";
import { useTabs } from "@/stores/tabs";

const LIBRARY = "/";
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

  useEffect(() => {
    useTabs.getState().load();
    useDensity.setState({ density: savedDensity() });
  }, []);
  useEffect(() => {
    document.documentElement.dataset.density = density;
  }, [density]);

  const tabs: TabItem[] = [
    { id: LIBRARY, label: "Library", icon: Library },
    ...papers.map((p) => ({ id: `/p/${p.id}`, label: p.title, icon: FileText, closable: true })),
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
          className="flex items-center px-4 font-mono text-reading text-ink no-underline hover:text-accent"
        >
          paprish
        </Link>
        <TabBar
          label="Open tabs"
          tabs={tabs}
          active={active}
          onSelect={(id) => router.push(id as "/")}
          onClose={close}
        />
        <div ref={setSlot} className="ml-auto flex shrink-0 items-center gap-1 pl-4" />
        <div className="flex shrink-0 items-center pr-2 pl-1">
          <ThemeButton />
        </div>
      </header>
      <TabActionsSlot value={slot}>
        {/* A new tab's page fades in, so the moments while it draws read as one soft change, not a flicker. */}
        <div key={path} className="page-enter min-h-0 flex-1">
          {children}
        </div>
      </TabActionsSlot>
      <Notices />
    </div>
  );
}
