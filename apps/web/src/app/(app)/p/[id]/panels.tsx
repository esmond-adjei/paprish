"use client";

import type { IDockviewPanelProps } from "dockview-react";
import dynamic from "next/dynamic";
import { createContext, use, useMemo } from "react";
import { PanelEmpty } from "@/components/PanelEmpty";
import { HeaderSlot, useHeaderSlot } from "@/components/PanelHeader";
import { Delayed, Spinner } from "@/components/ui/Loading";
import { ChatPanel } from "@/features/chat/ChatPanel";
import { MapPane } from "@/features/map/MapPane";
import { Inspector } from "@/features/map/panels/Inspector";
import { Outline } from "@/features/map/panels/Outline";
import { useMap } from "@/features/map/store";
import { saveAnnotatedPdf } from "@/features/notes/export";
import { NotesPanel } from "@/features/notes/NotesPanel";
import type { Brief, GoTo } from "@/features/reader/Reader";
import { Study } from "@/features/study/Study";
import { isBusy } from "@/lib/api";
import { exportPaperNotes } from "@/lib/exportNotes";
import type { GraphIndex } from "@/lib/graph";
import type { Palette } from "@/lib/palette";
import { useAnnotationStore } from "@/stores/annotations";
import { useTopicMentions } from "@/stores/notebooks";
import { useNoteInbox } from "@/stores/noteInbox";
import type { DocModel } from "@/types/docmodel";
import type { PaperRecord } from "@/types/library";
import type { SourceSpan } from "@/types/papergraph";
import type { PanelId } from "./Dock";
import { Waiting } from "./MapBar";

export interface Panels {
  paper: PaperRecord;
  doc: DocModel | null;
  index: GraphIndex | null;
  graphKey: string | null;
  palette: Palette | null;
  goTo: GoTo | null;
  present: ReadonlySet<PanelId>;
  onOpenSource?: (spans: SourceSpan[]) => void;
  openTopic: (node: string) => void;
  brief: Brief | null;
  retry: () => void;
  build: () => void;
}

export const PanelsContext = createContext<Panels | null>(null);

export const usePanels = () => {
  const value = use(PanelsContext);
  if (!value) throw new Error("panel outside the paper page");
  return value;
};

export function MapPanel(_: IDockviewPanelProps) {
  const p = usePanels();
  const header = useHeaderSlot("map");
  const mentions = useTopicMentions(p.paper.id);
  const paperId = p.paper.id;
  const notes = useMemo(
    () => ({
      mentions,
      open: (block: number) => useNoteInbox.getState().show(paperId, block),
    }),
    [mentions, paperId],
  );
  if (!p.index || !p.graphKey) {
    // A finished map still on its way from the server: nothing is being built, so say only that it is opening.
    if (p.paper.graph_version !== null && !isBusy(p.paper) && p.paper.status !== "failed")
      return (
        <Delayed>
          <div className="grid size-full place-items-center bg-page">
            <Spinner label="Opening the map" />
          </div>
        </Delayed>
      );
    return <Waiting paper={p.paper} onRetry={p.retry} onBuild={p.build} />;
  }
  return (
    <MapPane
      index={p.index}
      graphKey={p.graphKey}
      palette={p.palette}
      onOpenSource={p.onOpenSource}
      detachedDetails={p.present.has("details")}
      // The paper page's outline lives only in its own window.
      detachedOutline
      header={header}
      notes={notes}
    />
  );
}

export function PdfPanel(_: IDockviewPanelProps) {
  const p = usePanels();
  const picked = useMap((s) => s.selected.at(-1) ?? null);
  const hideFailed = useMap((s) => s.hideFailed);
  const header = useHeaderSlot("pdf");
  if (!p.paper.has_pdf) return <Waiting paper={p.paper} onRetry={p.retry} />;
  return (
    <HeaderSlot value={header}>
      <Reader
        paper={p.paper}
        doc={p.doc}
        index={p.index}
        goTo={p.goTo}
        besideMap={p.present.has("map") && p.index !== null}
        onTopic={p.openTopic}
        picked={picked}
        brief={p.brief}
        hideFailed={hideFailed}
        onExportNotes={() =>
          exportPaperNotes(p.paper, useAnnotationStore.getState().byPaper[p.paper.id] ?? [])
        }
        onSavePdf={() =>
          saveAnnotatedPdf(p.paper, useAnnotationStore.getState().byPaper[p.paper.id] ?? [])
        }
      />
    </HeaderSlot>
  );
}

export function DetailsPanel(_: IDockviewPanelProps) {
  const p = usePanels();
  const selected = useMap((s) => s.selected.length > 0);
  const layout = useMap((s) => s.layout);
  const header = useHeaderSlot("details");
  if (!p.index) return <PanelEmpty>Topic details appear here once the paper has a map.</PanelEmpty>;
  if (!selected)
    return <PanelEmpty>Select a topic on the map or a highlight in the PDF.</PanelEmpty>;
  return (
    <aside className="size-full overflow-hidden bg-page" aria-label="Details">
      <HeaderSlot value={header}>
        <Inspector index={p.index} layout={layout} onOpenSource={p.onOpenSource} />
      </HeaderSlot>
    </aside>
  );
}

export function OutlinePanel(_: IDockviewPanelProps) {
  const p = usePanels();
  if (!p.index) return <PanelEmpty>The outline appears here once the paper has a map.</PanelEmpty>;
  return (
    <div className="size-full bg-page">
      <Outline index={p.index} open panel />
    </div>
  );
}

export function AskPanel(_: IDockviewPanelProps) {
  const p = usePanels();
  const header = useHeaderSlot("chat");
  return (
    <HeaderSlot value={header}>
      <ChatPanel paperId={p.paper.id} doc={p.doc} onOpenSource={p.onOpenSource} />
    </HeaderSlot>
  );
}

export function NotebookPanel(_: IDockviewPanelProps) {
  const p = usePanels();
  const header = useHeaderSlot("notes");
  const topics = useMemo(
    () => (p.index ? [...p.index.byId.values()].map((n) => ({ id: n.id, label: n.label })) : []),
    [p.index],
  );
  return (
    <HeaderSlot value={header}>
      <NotesPanel
        paper={p.paper}
        onOpenSource={p.onOpenSource}
        topics={topics}
        onOpenTopic={p.openTopic}
      />
    </HeaderSlot>
  );
}

export function CardsPanel(_: IDockviewPanelProps) {
  const p = usePanels();
  const header = useHeaderSlot("cards");
  return (
    <HeaderSlot value={header}>
      <Study
        paperId={p.paper.id}
        readable={p.paper.has_document ?? false}
        revision={p.graphKey}
        onOpenSource={p.onOpenSource}
      />
    </HeaderSlot>
  );
}

export const COMPONENTS = {
  map: MapPanel,
  pdf: PdfPanel,
  details: DetailsPanel,
  outline: OutlinePanel,
  chat: AskPanel,
  notes: NotebookPanel,
  cards: CardsPanel,
};

export const Reader = dynamic(() => import("@/features/reader/Reader").then((m) => m.Reader), {
  ssr: false,
});
