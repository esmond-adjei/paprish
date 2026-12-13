"use client";

import { FileText, Library } from "lucide-react";
import { useState } from "react";
import { Wordmark } from "@/components/Logo";
import { Checkbox } from "@/components/ui/Checkbox";
import { TabBar, type TabItem } from "@/components/ui/TabBar";
import { LibraryView } from "./library/LibraryView";
import { type MockPaper, PAPERS } from "./mock";
import { Preview } from "./Preview";
import { PaperView } from "./paper/PaperView";

const LIBRARY = "library";

/** The app frame: one bar holding the tabs and the open tab's own actions, as in Zotero. */
export function AppMock({ initial }: { initial: "library" | "paper" }) {
  const first = PAPERS[0] as MockPaper;
  const [open, setOpen] = useState<MockPaper[]>(initial === "paper" ? [first] : []);
  const [active, setActive] = useState(initial === "paper" ? first.id : LIBRARY);
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const [loading, setLoading] = useState(false);

  const tabs: TabItem[] = [
    { id: LIBRARY, label: "Library", icon: Library },
    ...open.map((p) => ({ id: p.id, label: p.title, icon: FileText, closable: true })),
  ];

  const openPaper = (paper: MockPaper) => {
    if (!open.some((p) => p.id === paper.id)) setOpen([...open, paper]);
    setActive(paper.id);
  };
  const close = (id: string) => {
    const at = tabs.findIndex((t) => t.id === id);
    setOpen(open.filter((p) => p.id !== id));
    if (active === id) setActive(tabs[at - 1]?.id ?? LIBRARY);
  };

  return (
    <Preview
      extra={
        <Checkbox
          checked={loading}
          onChange={(e) => setLoading(e.target.checked)}
          className="text-caption"
        >
          Show loading
        </Checkbox>
      }
    >
      <div className="flex h-full flex-col">
        <div className="flex h-10 shrink-0 items-stretch border-b border-line bg-subtle">
          <span className="flex items-center px-3.5 text-reading text-ink">
            <Wordmark />
          </span>
          <TabBar
            label="Open tabs"
            tabs={tabs}
            active={active}
            onSelect={setActive}
            onClose={close}
          />
          <div ref={setSlot} className="ml-auto flex shrink-0 items-center gap-1 pr-2 pl-4" />
        </div>
        <div className="min-h-0 flex-1">
          <div hidden={active !== LIBRARY} className="h-full">
            <LibraryView
              slot={slot}
              active={active === LIBRARY}
              loading={loading}
              onOpen={openPaper}
            />
          </div>
          {open.map((p) => (
            <div key={p.id} hidden={active !== p.id} className="h-full">
              <PaperView paper={p} slot={slot} active={active === p.id} />
            </div>
          ))}
        </div>
      </div>
    </Preview>
  );
}
