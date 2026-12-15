"use client";

import {
  ChevronRight,
  Library,
  LibraryBig,
  type LucideIcon,
  Sparkle,
  TextSearch,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import type { AssistantStep, PaperRecord } from "@/types/library";
import { kindOf } from "./kinds";
import { gave, heightOf, type LookUp, type LookUpKind, stopsOf } from "./lookups";

type PaperNamed = (title: string) => PaperRecord | undefined;

const NAMES: Record<Exclude<LookUpKind, "other" | "read">, string> = {
  library: "Looked through the library",
  passages: "Searched inside the papers",
  web: "Searched arXiv and OpenAlex",
};

const ICONS: Record<Exclude<LookUpKind, "web">, LucideIcon> = {
  library: Library,
  passages: TextSearch,
  read: LibraryBig,
  other: Sparkle,
};

/** The sites' own marks, kept with the app so that showing them asks nothing of anyone. */
const Sites = () => (
  <span aria-hidden className="flex items-center gap-0.5">
    {["arxiv", "openalex"].map((site) => (
      // biome-ignore lint/performance/noImgElement: a tiny local mark
      <img key={site} src={`/logos/${site}.png`} alt="" className="size-3 object-contain" />
    ))}
  </span>
);

function Mark({ kind }: { kind: LookUpKind }) {
  if (kind === "web") return <Sites />;
  const Icon = ICONS[kind];
  return <Icon className="size-3.5" strokeWidth={1.75} aria-hidden />;
}

const Detail = ({ text }: { text: string }) => (
  <div
    data-presence="open"
    className="mt-1.5 mb-1 max-h-60 overflow-y-auto border-l-2 border-line-strong pl-2.5 text-caption leading-relaxed whitespace-pre-wrap text-muted"
  >
    {text}
  </div>
);

/** The papers taken down to read, as spines on a shelf: solid ones gave something, hollow ones had no map. */
function Shelf({
  looks,
  running,
  paperNamed,
}: {
  looks: LookUp[];
  running: boolean;
  paperNamed: PaperNamed;
}) {
  const [over, setOver] = useState<number | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const reading = running ? looks.findIndex((l) => !l.step.result) : -1;
  const shown = over ?? open ?? (reading < 0 ? null : reading);
  const look = shown === null ? undefined : looks[shown];
  const full = looks.filter(gave).length;
  const taken = open === null ? undefined : looks[open];
  return (
    <div>
      <ul
        aria-label="Papers read"
        className="mt-1.5 flex h-9 w-fit max-w-full items-end gap-[3px] border-b-2 border-line-strong px-1"
      >
        {looks.map((l, i) => {
          const paper = paperNamed(l.subject);
          const solid = gave(l);
          const out = i === reading || i === open;
          // The last book leans on its neighbours, as it does on a shelf with room left.
          const leans = !running && looks.length > 2 && i === looks.length - 1;
          return (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: look-ups only ever grow, in order
              key={i}
              data-presence="open"
              className={`min-w-1 shrink ${leans ? "ml-1.5 origin-bottom-left -rotate-12" : ""}`}
            >
              <button
                type="button"
                aria-label={`${l.subject}, ${l.step.result || "reading"}`}
                aria-expanded={l.step.detail ? i === open : undefined}
                onPointerEnter={() => setOver(i)}
                onPointerLeave={() => setOver(null)}
                onFocus={() => setOver(i)}
                onBlur={() => setOver(null)}
                onClick={() => l.step.detail && setOpen(i === open ? null : i)}
                style={{
                  height: heightOf(l.subject),
                  color: paper ? kindOf(paper).color : "var(--accent)",
                }}
                className={`flex w-2.5 max-w-full flex-col justify-between rounded-t-xs border py-1 transition-[translate] duration-200 hover:-translate-y-1 focus-visible:-translate-y-1 ${
                  i === reading
                    ? "animate-pulse border-accent bg-accent-pale"
                    : solid
                      ? "border-transparent bg-current"
                      : "border-line-strong bg-transparent"
                } ${out ? "-translate-y-1" : ""}`}
              >
                {[0, 1].map((band) => (
                  <span
                    key={band}
                    aria-hidden
                    className={`block h-px w-full ${solid ? "bg-page opacity-70" : "bg-line-strong"}`}
                  />
                ))}
              </button>
            </li>
          );
        })}
      </ul>
      <p className="mt-1 flex h-5 min-w-0 items-center gap-2 text-caption text-muted" aria-hidden>
        {look ? (
          <>
            <span className={`min-w-0 fade-end ${shown === reading ? "shimmer" : "text-ink"}`}>
              {look.subject}
            </span>
            {look.step.result && <span className="shrink-0">{look.step.result}</span>}
          </>
        ) : full === looks.length ? (
          "Point at one to see its title"
        ) : (
          `${full || "None"} of them had a map`
        )}
      </p>
      {taken?.step.detail && <Detail text={taken.step.detail} />}
    </div>
  );
}

/** One search, its words on the left and what it brought on the right. */
function Query({ look, running }: { look: LookUp; running: boolean }) {
  const [open, setOpen] = useState(false);
  const { kind, subject, step } = look;
  const said = kind === "library" ? subject || "every paper" : subject;
  const waiting = running && !step.result;
  const line = (
    <>
      <span className={`min-w-0 flex-1 fade-end ${waiting ? "shimmer" : ""}`} title={said}>
        {kind === "library" ? said : `“${said}”`}
      </span>
      <span className={`shrink-0 tabular-nums ${step.error ? "text-danger" : ""}`}>
        {step.result?.replace(/ found$/, "")}
      </span>
    </>
  );
  const row = "flex h-6 min-w-0 items-center gap-3 text-left text-caption text-muted";
  return (
    <li data-presence="open" className="min-w-0">
      {step.detail ? (
        <button
          type="button"
          aria-expanded={open}
          className={`${row} -mx-1 w-[calc(100%+8px)] rounded-xs px-1 hover:bg-hover hover:text-ink`}
          onClick={() => setOpen(!open)}
        >
          {line}
        </button>
      ) : (
        <span className={row}>{line}</span>
      )}
      {open && step.detail && <Detail text={step.detail} />}
    </li>
  );
}

function Stop({
  looks,
  running,
  last,
  paperNamed,
}: {
  looks: LookUp[];
  running: boolean;
  last: boolean;
  paperNamed: PaperNamed;
}) {
  const kind = looks[0]?.kind ?? "other";
  const count = looks.length;
  const title: ReactNode =
    kind === "read"
      ? `Took down ${count} ${count === 1 ? "paper" : "papers"}`
      : kind === "other"
        ? looks[0]?.subject
        : NAMES[kind];
  return (
    <li className="relative min-w-0 pb-3 pl-8 last:pb-0">
      {!last && <span aria-hidden className="absolute top-6 bottom-0.5 left-[11px] w-px bg-line" />}
      <span className="absolute top-0 left-0 grid size-6 place-items-center text-icon">
        <Mark kind={kind} />
      </span>
      <p className="flex min-h-6 items-center text-caption text-body">{title}</p>
      {kind === "read" ? (
        <Shelf looks={looks} running={running} paperNamed={paperNamed} />
      ) : (
        kind !== "other" && (
          <ul className="grid grid-cols-[minmax(0,1fr)]">
            {looks.map((l, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: look-ups only ever grow, in order
              <Query key={i} look={l} running={running} />
            ))}
          </ul>
        )
      )}
    </li>
  );
}

/** The assistant's way to its answer, stop by stop; folded to one line once the answer is there. */
export function LookUps({
  steps,
  running = false,
  paperNamed,
}: {
  steps: AssistantStep[];
  running?: boolean;
  paperNamed: PaperNamed;
}) {
  const [open, setOpen] = useState(false);
  const stops = stopsOf(steps);
  const trail = (
    <ol className="grid grid-cols-[minmax(0,1fr)]" aria-label="Look-ups">
      {stops.map((looks, i) => (
        <Stop
          // biome-ignore lint/suspicious/noArrayIndexKey: stops only ever grow, in order
          key={i}
          looks={looks}
          running={running}
          last={i === stops.length - 1}
          paperNamed={paperNamed}
        />
      ))}
    </ol>
  );
  if (running) return <div className="mb-4">{trail}</div>;
  const kinds = [...new Set(stops.map((s) => s[0]?.kind ?? "other"))].filter((k) => k !== "other");
  return (
    <div className="mb-3">
      <button
        type="button"
        aria-expanded={open}
        className="-ml-1 flex h-control-sm items-center gap-1 rounded-xs px-1 text-caption text-muted hover:text-ink"
        onClick={() => setOpen(!open)}
      >
        <ChevronRight
          className={`size-3.5 transition-transform ${open ? "rotate-90" : ""}`}
          strokeWidth={2}
          aria-hidden
        />
        Looked things up {steps.length} {steps.length === 1 ? "time" : "times"}
        <span className="ml-1.5 flex items-center gap-1.5">
          {kinds.map((k) => (
            <Mark key={k} kind={k} />
          ))}
        </span>
      </button>
      {open && <div className="mt-1.5">{trail}</div>}
    </div>
  );
}
