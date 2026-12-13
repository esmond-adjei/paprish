"use client";

import {
  ArrowUp,
  BookA,
  ChevronDown,
  ChevronRight,
  Files,
  FileText,
  Highlighter,
  KeyRound,
  ListTree,
  Maximize2,
  MessageSquare,
  Minus,
  MoreHorizontal,
  Network,
  PanelLeft,
  Plus,
  Search,
  SquarePen,
  X,
} from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { IconButton } from "@/components/ui/IconButton";
import { Pane } from "@/components/ui/Pane";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Toolbar } from "@/components/ui/Toolbar";
import { HIGHLIGHTS, type MockPaper } from "../mock";

type View = "map" | "both" | "pdf";
type Side = "highlights" | "terms" | "pages" | "outline";

const FOCUS_MS = 1600;

const SIDES: [Side, string, typeof Highlighter, string][] = [
  ["highlights", "Highlights", Highlighter, "1"],
  ["terms", "Terms", BookA, "2"],
  ["pages", "Pages", Files, "3"],
  ["outline", "Outline", ListTree, "4"],
];

const OUTLINE = [
  "1 Introduction",
  "2 Related work",
  "3 Learning the budget",
  "3.1 Contextual bandit",
  "4 Experiments",
  "5 Limitations",
];
const TERMS = ["Metareasoning", "Computation budget", "Contextual bandit", "Anytime planner"];
const PAGES = [1, 2, 3, 4, 5, 6, 7, 8];

/** One bar per pane: its name on the left, its own tools on the right. */
function PaneHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex h-control-lg shrink-0 items-center gap-1 border-b border-line bg-page pr-1 pl-gutter">
      <h2 className="eyebrow mr-auto">{title}</h2>
      {children}
    </div>
  );
}

function SideContent({ side }: { side: Side }) {
  const [mainOnly, setMainOnly] = useState(false);
  if (side === "highlights") {
    return (
      <>
        <div className="px-3 pb-1">
          <Checkbox
            checked={mainOnly}
            onChange={(e) => setMainOnly(e.target.checked)}
            className="text-caption"
          >
            Main points only
          </Checkbox>
        </div>
        <ul>
          {HIGHLIGHTS.map((h) => (
            <li key={h.text}>
              <button
                type="button"
                className="grid w-full gap-1 border-l-2 py-2.5 pr-gutter pl-3 text-left hover:bg-hover"
                style={{ borderColor: `var(--b-${h.colour}-line)` }}
              >
                <span className="quote text-ui">{h.text}</span>
                <span className="text-caption text-muted">
                  Page {h.page}, {h.kind.toLowerCase()}
                  {h.own ? ", yours" : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </>
    );
  }
  if (side === "pages") {
    return (
      <div className="grid grid-cols-2 gap-3 px-gutter">
        {PAGES.map((n) => (
          <button
            key={n}
            type="button"
            aria-label={`Page ${n}`}
            aria-current={n === 4 ? "page" : undefined}
            className="group grid gap-1 text-caption text-muted aria-[current=page]:text-accent"
          >
            <span className="block aspect-[3/4] border border-line bg-surface group-aria-[current=page]:border-accent" />
            {n}
          </button>
        ))}
      </div>
    );
  }
  const items = side === "outline" ? OUTLINE : TERMS;
  return (
    <ul>
      {items.map((s) => (
        <li key={s}>
          <button
            type="button"
            className={`flex h-row w-full items-center pr-gutter text-left text-ui text-body hover:bg-hover hover:text-ink ${
              /^\d\.\d/.test(s) ? "pl-8" : "pl-gutter"
            }`}
          >
            {s}
          </button>
        </li>
      ))}
    </ul>
  );
}

function Mark({ colour, children }: { colour: string; children: ReactNode }) {
  return (
    <mark
      style={{
        background: `var(--hl-${colour})`,
        color: "inherit",
        boxShadow: `inset 0 -2px var(--hl-${colour}-edge)`,
      }}
    >
      {children}
    </mark>
  );
}

function PdfPane({ pages }: { pages: number }) {
  return (
    <section aria-label="PDF" data-presence="open" className="flex min-h-0 min-w-0 flex-1 flex-col">
      <PaneHeader title="PDF">
        <span className="mr-2 flex items-center gap-1.5 text-caption text-muted">
          <input
            aria-label="Page"
            defaultValue="4"
            className="h-control-sm w-10 rounded-sm border border-edge bg-surface text-center font-mono text-caption text-ink"
          />
          of {pages}
        </span>
        <Toolbar label="PDF tools">
          <IconButton icon={Minus} label="Zoom out" shortcut="-" />
          <span className="w-12 text-center font-mono text-caption text-muted tabular-nums">
            120%
          </span>
          <IconButton icon={Plus} label="Zoom in" shortcut="+" />
          <IconButton icon={Maximize2} label="Fit to width" shortcut="0" />
          <IconButton icon={Search} label="Find in the PDF" shortcut="Ctrl F" />
        </Toolbar>
      </PaneHeader>
      <div data-pdf-scroll className="min-h-0 flex-1 overflow-y-auto bg-hover px-6 py-8">
        <article
          className="mx-auto grid max-w-[680px] gap-4 px-14 py-12 font-serif leading-relaxed"
          style={{ background: "#ffffff", color: "#1c1c1c", fontSize: 15 }}
        >
          <h3 className="font-serif font-semibold" style={{ color: "#111111", fontSize: 19 }}>
            3 Learning the budget
          </h3>
          <p>
            A planner that runs for longer usually returns a better plan, but a robot cannot afford
            to wait the same long time at every step.{" "}
            <Mark colour="claim">
              The budget adapts to the difficulty of each input rather than to the average.
            </Mark>{" "}
            When the scene is open and the goal is near, a short search is enough; when obstacles
            crowd the path, the same short search fails.
          </p>
          <p>
            <Mark colour="method">
              We frame budget selection as a contextual bandit over a small set of planner settings.
            </Mark>{" "}
            The context is a compact summary of the task state, and{" "}
            <span data-cite="reward">
              the reward trades the quality of the resulting action against the time it took to
              compute.
            </span>
          </p>
          <h4 className="font-serif font-semibold" style={{ color: "#111111", fontSize: 16 }}>
            3.1 Contextual bandit
          </h4>
          <p>
            Each arm is a planner configuration with a fixed time limit.{" "}
            <span data-cite="refit">
              We use a linear model with an exploration bonus, refit every few hundred steps, so the
              policy keeps up as the robot meets new situations.
            </span>
          </p>
          <p style={{ color: "#555555" }}>4</p>
        </article>
      </div>
    </section>
  );
}

const BRANCH_NODES: [string, string, number, number][] = [
  ["question", "When is more planning worth it?", -1, -110],
  ["method", "Bandit over planner settings", -1, 0],
  ["definition", "Metareasoning", -1, 110],
  ["result", "41% less compute, same success", 1, -110],
  ["claim", "Budgets track input difficulty", 1, 0],
  ["limitation", "Only tested in simulation", 1, 110],
];

function MapPane() {
  return (
    <section
      aria-label="Map"
      data-presence="open"
      className="flex min-h-0 min-w-0 flex-1 flex-col border-r border-line"
    >
      <PaneHeader title="Map">
        <Button variant="ghost" className="mr-1">
          Argument view
          <ChevronDown className="size-3.5" strokeWidth={1.75} aria-hidden />
        </Button>
        <Toolbar label="Map tools">
          <IconButton icon={ListTree} label="Outline" shortcut="O" />
          <IconButton icon={KeyRound} label="Colour key" shortcut="K" />
          <IconButton icon={Maximize2} label="Show the whole map" shortcut="0" />
        </Toolbar>
      </PaneHeader>
      <div className="relative min-h-0 flex-1 bg-page">
        <svg
          viewBox="-420 -170 840 340"
          className="size-full"
          role="img"
          aria-label="A map of the paper: the main claim with six branches"
        >
          {BRANCH_NODES.map(([b, , side, y]) => (
            <path
              key={b}
              d={`M ${side * 110} 0 C ${side * 150} 0, ${side * 150} ${y}, ${side * 205} ${y}`}
              fill="none"
              stroke={`var(--b-${b}-line)`}
              strokeWidth={3}
            />
          ))}
          <rect x={-110} y={-26} width={220} height={52} rx={14} fill="var(--g11)" />
          <text
            x={0}
            y={5}
            textAnchor="middle"
            fontSize={13}
            fill="var(--g1)"
            fontFamily="var(--font-sans)"
          >
            Learned budgets save compute
          </text>
          {BRANCH_NODES.map(([b, label, side, y]) => (
            <g key={b}>
              <rect
                x={side < 0 ? -415 : 205}
                y={y - 18}
                width={210}
                height={36}
                rx={8}
                fill={`var(--b-${b}-fill)`}
              />
              <text
                x={side < 0 ? -310 : 310}
                y={y + 4}
                textAnchor="middle"
                fontSize={12}
                fill="var(--b-on)"
                fontFamily="var(--font-sans)"
              >
                {label}
              </text>
            </g>
          ))}
        </svg>
      </div>
    </section>
  );
}

function Cite({ page, onClick }: { page: number; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Show the source on page ${page}`}
      className="inline-flex h-5 items-center border border-accent px-1 align-baseline font-mono text-caption text-accent hover:bg-accent-pale"
    >
      p. {page}
    </button>
  );
}

function AskContent({ onCite, onClose }: { onCite: (id: string) => void; onClose: () => void }) {
  const [thoughts, setThoughts] = useState(false);
  return (
    <section aria-label="Ask" className="flex h-full min-h-0 flex-col bg-page">
      <PaneHeader title="Ask">
        <IconButton icon={SquarePen} label="New conversation" />
        <IconButton icon={X} label="Close Ask" onClick={onClose} />
      </PaneHeader>
      <div className="grid min-h-0 flex-1 content-start gap-5 overflow-y-auto px-gutter py-4">
        <p className="ml-auto max-w-[85%] bg-subtle px-3 py-2 text-reading text-ink">
          How do they decide the budget at each step?
        </p>
        <div className="grid gap-2">
          <button
            type="button"
            aria-expanded={thoughts}
            onClick={() => setThoughts(!thoughts)}
            className="flex h-control-sm w-fit items-center gap-1 text-caption text-muted hover:text-ink"
          >
            <ChevronRight
              className={`size-3.5 transition-transform duration-150 ${thoughts ? "rotate-90" : ""}`}
              strokeWidth={1.75}
              aria-hidden
            />
            Thought for 4 seconds
          </button>
          <div
            data-open={thoughts}
            className="overflow-hidden transition-[height,visibility] transition-discrete duration-200 ease-(--ease) data-[open=false]:invisible data-[open=false]:h-0"
          >
            <p className="border-l-2 border-line pl-3 text-caption text-muted">
              Looked for the method section, then the definition of the reward.
            </p>
          </div>
          <p className="text-reading text-body">
            They treat it as a contextual bandit: each option is a planner setting with its own time
            limit, and a small model picks one from a summary of the current situation. The reward
            weighs how good the action was against how long it took, so easy moments get short
            searches. <Cite page={4} onClick={() => onCite("reward")} /> The model is refit every
            few hundred steps to keep up with new situations.{" "}
            <Cite page={4} onClick={() => onCite("refit")} />
          </p>
        </div>
      </div>
      <form className="border-t border-line p-3" onSubmit={(e) => e.preventDefault()}>
        <div className="flex items-end gap-2 rounded-md border border-edge bg-surface p-2">
          <textarea
            aria-label="Ask about this paper"
            rows={2}
            placeholder="Ask about this paper"
            className="min-h-0 flex-1 resize-none bg-transparent text-ui text-ink placeholder:text-muted focus-visible:outline-none"
          />
          <IconButton
            icon={ArrowUp}
            label="Send"
            shortcut="Enter"
            type="submit"
            className="bg-accent text-on-accent hover:bg-accent-hover hover:text-on-accent"
          />
        </div>
      </form>
    </section>
  );
}

export function PaperView({
  paper,
  slot,
  active,
}: {
  paper: MockPaper;
  slot: HTMLElement | null;
  active: boolean;
}) {
  const [view, setView] = useState<View>("pdf");
  const [side, setSide] = useState<Side | null>("highlights");
  const [lastSide, setLastSide] = useState<Side>("highlights");
  const [ask, setAsk] = useState(true);
  const [sideWidth, setSideWidth] = useState(288);
  const [askWidth, setAskWidth] = useState(368);
  const root = useRef<HTMLDivElement>(null);
  const showPdf = view !== "map";

  const pick = (s: Side | null) => {
    setSide(s);
    if (s) setLastSide(s);
  };

  const cite = (id: string) => {
    if (view === "map") setView("both");
    requestAnimationFrame(() => {
      const el = root.current?.querySelector<HTMLElement>(`[data-cite="${id}"]`);
      if (!el) return;
      const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
      el.classList.remove("cite-focus");
      void el.offsetWidth;
      el.classList.add("cite-focus");
      window.setTimeout(() => el.classList.remove("cite-focus"), FOCUS_MS);
    });
  };

  return (
    <div ref={root} className="flex h-full min-h-0">
      {active &&
        slot &&
        createPortal(
          <>
            <SegmentedControl
              label="View"
              value={view}
              onChange={setView}
              options={[
                { value: "map", label: "Map", icon: Network },
                { value: "both", label: "Both" },
                { value: "pdf", label: "PDF", icon: FileText },
              ]}
            />
            <Toolbar label="Paper" className="ml-2">
              <IconButton icon={Search} label="Search the paper" shortcut="Ctrl K" />
              <IconButton
                icon={MessageSquare}
                label="Ask"
                shortcut="A"
                pressed={ask}
                onClick={() => setAsk(!ask)}
              />
              <IconButton icon={MoreHorizontal} label="More" />
            </Toolbar>
          </>,
          slot,
        )}

      {view !== "pdf" && <MapPane />}
      {showPdf && (
        <Toolbar
          label="Reader panels"
          orientation="vertical"
          className="w-11 shrink-0 items-center border-r border-line bg-page py-2"
        >
          <IconButton
            icon={PanelLeft}
            tooltipSide="right"
            label={side ? "Hide the side panel" : "Show the side panel"}
            onClick={() => pick(side ? null : lastSide)}
          />
          <span className="my-1 h-px w-6 bg-line" aria-hidden />
          {SIDES.map(([key, label, icon, shortcut]) => (
            <IconButton
              key={key}
              icon={icon}
              label={label}
              shortcut={shortcut}
              tooltipSide="right"
              pressed={side === key}
              onClick={() => pick(side === key ? null : key)}
            />
          ))}
        </Toolbar>
      )}
      {showPdf && (
        <Pane
          label={`the ${lastSide} panel`}
          width={sideWidth}
          onWidth={setSideWidth}
          min={220}
          max={440}
          edge="right"
          open={!!side}
          className="bg-page"
        >
          <PaneHeader title={SIDES.find(([s]) => s === lastSide)?.[1] ?? ""} />
          <div className="min-h-0 flex-1 overflow-y-auto py-2">
            <SideContent side={lastSide} />
          </div>
        </Pane>
      )}
      {showPdf && <PdfPane pages={paper.pages} />}
      <Pane
        label="Ask"
        width={askWidth}
        onWidth={setAskWidth}
        min={300}
        max={560}
        edge="left"
        open={ask}
      >
        <AskContent onCite={cite} onClose={() => setAsk(false)} />
      </Pane>
    </div>
  );
}
