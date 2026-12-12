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
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { IconButton } from "@/components/ui/IconButton";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Toolbar } from "@/components/ui/Toolbar";
import { HIGHLIGHTS, PAPERS } from "../mock";
import { Preview } from "../Preview";

type View = "map" | "both" | "pdf";
type Side = "highlights" | "terms" | "pages" | "outline";

const PAPER = PAPERS[0];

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

/** One bar per pane: its name on the left, its own tools on the right. */
function PaneHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex h-control-lg shrink-0 items-center gap-1 border-b border-line bg-page pr-1 pl-gutter">
      <h2 className="eyebrow mr-auto">{title}</h2>
      {children}
    </div>
  );
}

function SidePanel({ side }: { side: Side }) {
  const [mainOnly, setMainOnly] = useState(false);
  const label = SIDES.find(([s]) => s === side)?.[1] ?? "";
  return (
    <section
      aria-label={label}
      className="flex min-h-0 w-72 shrink-0 flex-col border-r border-line bg-page"
    >
      <PaneHeader title={label} />
      <div className="min-h-0 flex-1 overflow-y-auto py-2">
        {side === "highlights" && (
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
        )}
        {side === "outline" && (
          <ul>
            {OUTLINE.map((s) => (
              <li key={s}>
                <button
                  type="button"
                  className={`flex h-row w-full items-center pr-gutter text-left text-ui text-body hover:bg-hover hover:text-ink ${s.includes(".") ? "pl-8" : "pl-gutter"}`}
                >
                  {s}
                </button>
              </li>
            ))}
          </ul>
        )}
        {side === "terms" && (
          <ul>
            {TERMS.map((t) => (
              <li key={t}>
                <button
                  type="button"
                  className="flex h-row w-full items-center px-gutter text-left text-ui text-body hover:bg-hover hover:text-ink"
                >
                  {t}
                </button>
              </li>
            ))}
          </ul>
        )}
        {side === "pages" && (
          <div className="grid grid-cols-2 gap-3 px-gutter">
            {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
              <button
                key={n}
                type="button"
                aria-label={`Page ${n}`}
                aria-current={n === 4 ? "page" : undefined}
                className="grid gap-1 text-caption text-muted aria-[current=page]:text-accent"
              >
                <span className="block aspect-[3/4] border border-line bg-surface aria-[current=page]:border-accent" />
                {n}
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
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

function PdfPane() {
  return (
    <section aria-label="PDF" className="flex min-h-0 min-w-0 flex-1 flex-col">
      <PaneHeader title="PDF">
        <span className="mr-2 flex items-center gap-1.5 text-caption text-muted">
          <input
            aria-label="Page"
            defaultValue="4"
            className="h-control-sm w-10 border border-edge bg-surface text-center font-mono text-caption text-ink"
          />
          of {PAPER?.pages}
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
      <div className="min-h-0 flex-1 overflow-y-auto bg-hover px-6 py-8">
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
            The context is a compact summary of the task state, and the reward trades the quality of
            the resulting action against the time it took to compute.
          </p>
          <h4 className="font-serif font-semibold" style={{ color: "#111111", fontSize: 16 }}>
            3.1 Contextual bandit
          </h4>
          <p>
            Each arm is a planner configuration with a fixed time limit. We use a linear model with
            an exploration bonus, refit every few hundred steps, so the policy keeps up as the robot
            meets new situations.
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
    <section aria-label="Map" className="flex min-h-0 min-w-0 flex-1 flex-col border-r border-line">
      <PaneHeader title="Map">
        <Button variant="ghost" size="sm" className="mr-1">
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
            fontSize={14}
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

function AskPane({ onClose }: { onClose: () => void }) {
  const [thoughts, setThoughts] = useState(false);
  return (
    <section
      aria-label="Ask"
      className="flex min-h-0 w-[23rem] shrink-0 flex-col border-l border-line bg-page"
    >
      <PaneHeader title="Ask">
        <IconButton icon={SquarePen} label="New conversation" />
        <IconButton icon={X} label="Close Ask" shortcut="Esc" onClick={onClose} />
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
              className={`size-3.5 ${thoughts ? "rotate-90" : ""}`}
              strokeWidth={1.75}
              aria-hidden
            />
            Thought for 4 seconds
          </button>
          {thoughts && (
            <p className="border-l-2 border-line pl-3 text-caption text-muted">
              Looked for the method section, then the definition of the reward.
            </p>
          )}
          <p className="text-reading text-body">
            They treat it as a contextual bandit: each option is a planner setting with its own time
            limit, and a small model picks one from a summary of the current situation.{" "}
            <button
              type="button"
              className="inline-flex h-5 items-center border border-accent px-1 align-baseline font-mono text-caption text-accent hover:bg-accent-pale"
            >
              p. 4
            </button>{" "}
            The reward weighs how good the action was against how long it took, so easy moments get
            short searches.
          </p>
        </div>
      </div>
      <form className="grid gap-2 border-t border-line p-3" onSubmit={(e) => e.preventDefault()}>
        <label htmlFor="ask-input" className="sr-only">
          Ask about this paper
        </label>
        <div className="flex items-end gap-2 border border-edge bg-surface p-2">
          <textarea
            id="ask-input"
            rows={2}
            placeholder="Ask about this paper"
            className="min-h-0 flex-1 resize-none bg-transparent text-ui text-ink placeholder:text-muted focus-visible:outline-none"
          />
          <Button type="submit" variant="primary" size="sm" icon={ArrowUp} aria-label="Send" />
        </div>
        <p className="text-caption text-muted">Answers cite the page they come from.</p>
      </form>
    </section>
  );
}

export function PaperMock() {
  const [view, setView] = useState<View>("pdf");
  const [side, setSide] = useState<Side | null>("highlights");
  const [ask, setAsk] = useState(true);
  const showPdf = view !== "map";

  return (
    <Preview>
      <div className="flex h-full flex-col">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-page px-3">
          <Link
            href="/design/library"
            className="px-1 font-mono text-reading text-ink no-underline hover:text-accent"
          >
            paprish
          </Link>
          <span className="h-5 w-px bg-line" aria-hidden />
          <div className="min-w-0 flex-1">
            <h1 className="truncate font-sans text-ui font-medium text-ink">{PAPER?.title}</h1>
            <p className="truncate text-caption text-muted">
              {PAPER?.authors}, {PAPER?.year}
            </p>
          </div>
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
            <IconButton icon={Search} label="Search the paper" shortcut="Ctrl K" size="lg" />
            <IconButton
              icon={MessageSquare}
              label="Ask"
              shortcut="A"
              size="lg"
              pressed={ask}
              onClick={() => setAsk(!ask)}
            />
            <IconButton icon={MoreHorizontal} label="More" size="lg" />
          </Toolbar>
        </header>

        <div className="flex min-h-0 flex-1">
          {view !== "pdf" && <MapPane />}
          {showPdf && (
            <Toolbar
              label="Reader panels"
              orientation="vertical"
              className="w-11 shrink-0 items-center border-r border-line bg-page py-2"
            >
              <IconButton
                icon={PanelLeft}
                label={side ? "Hide the side panel" : "Show the side panel"}
                onClick={() => setSide(side ? null : "highlights")}
              />
              <span className="my-1 h-px w-6 bg-line" aria-hidden />
              {SIDES.map(([key, label, icon, shortcut]) => (
                <IconButton
                  key={key}
                  icon={icon}
                  label={label}
                  shortcut={shortcut}
                  pressed={side === key}
                  onClick={() => setSide(side === key ? null : key)}
                />
              ))}
            </Toolbar>
          )}
          {showPdf && side && <SidePanel side={side} />}
          {showPdf && <PdfPane />}
          {ask && <AskPane onClose={() => setAsk(false)} />}
        </div>
      </div>
    </Preview>
  );
}
