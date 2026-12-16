"use client";

import {
  ArrowRight,
  Bookmark,
  FileText,
  Highlighter,
  Library as LibraryIcon,
  ListTree,
  Minus,
  Plus,
  Search,
  Settings,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { EmptyState } from "@/components/ui/EmptyState";
import { SearchField, TextField } from "@/components/ui/Field";
import { IconButton } from "@/components/ui/IconButton";
import { Kbd } from "@/components/ui/Kbd";
import { Loading, Progress, Skeleton, Spinner } from "@/components/ui/Loading";
import { Pane } from "@/components/ui/Pane";
import { Presence } from "@/components/ui/Presence";
import { Section } from "@/components/ui/Section";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { TabBar, type TabItem } from "@/components/ui/TabBar";
import { Toolbar } from "@/components/ui/Toolbar";
import { BRANCHES } from "@/lib/palette";

const hex = (rgb: string) => {
  const [r = 0, g = 0, b = 0] = rgb.match(/\d+/g)?.map(Number) ?? [];
  return `#${[r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
};

/** Reads a computed style after every theme or density change, so the page shows real values. */
function useComputed<T extends HTMLElement>(read: (el: T) => string) {
  const ref = useRef<T>(null);
  const [value, setValue] = useState("");
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const frame = el.closest("[data-theme]");
    const update = () => setValue(read(el));
    update();
    const watch = new MutationObserver(update);
    if (frame) watch.observe(frame, { attributes: true });
    return () => watch.disconnect();
  }, [read]);
  return [ref, value] as const;
}

const readBackground = (el: HTMLElement) => hex(getComputedStyle(el).backgroundColor);
const readHeight = (el: HTMLElement) => `${Math.round(el.getBoundingClientRect().height)} px`;

function Swatch({ token, role, className }: { token: string; role: string; className: string }) {
  const [ref, value] = useComputed<HTMLSpanElement>(readBackground);
  return (
    <div className="flex items-center gap-3">
      <span ref={ref} className={`size-10 shrink-0 border border-line ${className}`} />
      <div className="min-w-0">
        <p className="font-mono text-caption text-ink">{token}</p>
        <p className="text-caption text-muted">
          {role} <span className="font-mono text-muted">{value}</span>
        </p>
      </div>
    </div>
  );
}

function SizeBar({ token, use, className }: { token: string; use: string; className: string }) {
  const [ref, value] = useComputed<HTMLSpanElement>(readHeight);
  return (
    <div className="flex items-center gap-4">
      <span ref={ref} className={`w-16 shrink-0 bg-accent-pale ${className}`} />
      <p className="font-mono text-caption text-ink">{token}</p>
      <p className="text-caption text-muted">
        {value}, {use}
      </p>
    </div>
  );
}

function Part({
  title,
  intro,
  children,
}: {
  title: string;
  intro?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="grid gap-5 border-t border-line py-10">
      <div className="grid max-w-2xl gap-1.5">
        <h2 className="text-heading">{title}</h2>
        {intro && <p className="text-ui text-muted">{intro}</p>}
      </div>
      {children}
    </section>
  );
}

function Label({ children }: { children: ReactNode }) {
  return <p className="eyebrow">{children}</p>;
}

const COLOURS: [string, [string, string, string][]][] = [
  [
    "Surfaces",
    [
      ["page", "app background", "bg-page"],
      ["surface", "panes, fields, popovers", "bg-surface"],
      ["subtle", "sunken areas, user turns", "bg-subtle"],
      ["hover", "a control under the pointer", "bg-hover"],
      ["pressed", "a control being pressed", "bg-pressed"],
      ["selected", "the chosen row or option", "bg-selected"],
    ],
  ],
  [
    "Text and icons",
    [
      ["ink", "titles, values, high emphasis", "bg-ink"],
      ["emphasis", "quotes, strong body", "bg-emphasis"],
      ["body", "running text", "bg-body"],
      ["muted", "metadata, hints (4.5:1)", "bg-muted"],
      ["icon", "icons only, never text (3:1)", "bg-icon"],
    ],
  ],
  [
    "Lines",
    [
      ["line", "dividers between groups", "bg-line"],
      ["line-strong", "pane and popover outlines", "bg-line-strong"],
      ["edge", "field borders, as soft as the tab outline", "bg-edge"],
    ],
  ],
  [
    "Accent and status",
    [
      ["accent", "focus, selection, the primary action, links", "bg-accent"],
      ["accent-pale", "selected backgrounds", "bg-accent-pale"],
      ["danger", "failure and deletion only", "bg-danger"],
      ["success", "done, such as a map that is ready", "bg-success"],
      ["warning", "needs attention, not broken", "bg-warning"],
    ],
  ],
];

const TYPE: [string, string, string, string][] = [
  ["text-display", "26 / 32", "page titles, one per page", "font-sans"],
  ["text-heading", "20 / 28", "pane and section headings", "font-sans"],
  ["text-title", "17 / 24", "paper titles, dialog titles", "font-sans font-medium"],
  ["text-reading", "15 / 24", "abstracts, answers, anything read at length", "font-sans"],
  ["text-ui", "14 / 20", "controls, lists, table cells", "font-sans"],
  ["text-caption", "13 / 18", "metadata, labels, hints; the smallest text", "font-sans"],
];

export function Catalogue() {
  const [view, setView] = useState<"map" | "both" | "pdf">("both");
  const [mainOnly, setMainOnly] = useState(true);
  const [busy, setBusy] = useState(false);
  const [pressed, setPressed] = useState(true);
  const [shown, setShown] = useState(true);
  const [pane, setPane] = useState(240);
  const [tab, setTab] = useState("library");
  const [tabs, setTabs] = useState<TabItem[]>([
    { id: "library", label: "Library", icon: LibraryIcon },
    { id: "a", label: "Attention Is All You Need", icon: FileText, closable: true },
    {
      id: "b",
      label: "Diffusion Policy: Visuomotor Policy Learning via Action Diffusion",
      icon: FileText,
      closable: true,
    },
  ]);

  return (
    <main className="h-full overflow-y-auto">
      <div className="mx-auto max-w-5xl px-8 pt-12 pb-24">
        <header className="grid max-w-2xl gap-3 pb-10">
          <p className="eyebrow">Paprish design system</p>
          <h1 className="text-display">Calm, consistent, readable</h1>
          <p className="text-reading text-body">
            Every colour, size and control the app uses, drawn from the same tokens in{" "}
            <code className="font-mono text-ui">globals.css</code> and components in{" "}
            <code className="font-mono text-ui">components/ui</code>. Switch theme and density
            above; nothing here changes your settings. The reasoning lives in{" "}
            <code className="font-mono text-ui">docs/decisions/018-design-system.md</code>.
          </p>
        </header>

        <Part
          title="Colour"
          intro="Grey for chrome, cobalt for focus and selection, branch hues only for the map's meaning and paper types, red only for failure. Every text pair meets 4.5:1 and every icon 3:1, checked by a unit test. Field borders stay soft on purpose; a focused field turns its border cobalt, as the composer does."
        >
          <div className="grid gap-8 md:grid-cols-2">
            {COLOURS.map(([group, rows]) => (
              <div key={group} className="grid content-start gap-3">
                <Label>{group}</Label>
                {rows.map(([token, role, cls]) => (
                  <Swatch key={token} token={token} role={role} className={cls} />
                ))}
              </div>
            ))}
            <div className="grid content-start gap-3">
              <Label>Map branches</Label>
              <div className="flex flex-wrap gap-2">
                {BRANCHES.map((b) => (
                  <span
                    key={b}
                    className="inline-flex h-control-sm items-center px-2 text-caption"
                    style={{ background: `var(--b-${b}-fill)`, color: "var(--b-on)" }}
                  >
                    {b}
                  </span>
                ))}
              </div>
              <p className="text-caption text-muted">
                Topic fills and lines on the canvas, and dots that match them.
              </p>
            </div>
          </div>
        </Part>

        <Part
          title="Type"
          intro="Six named steps replace the raw pixel sizes. Mono is Paprish speaking (headings, labels), Inter is the interface, and serif is the paper's own words."
        >
          <div className="grid gap-5">
            {TYPE.map(([token, size, use, family]) => (
              <div key={token} className="grid gap-1 md:grid-cols-[12rem_1fr] md:gap-6">
                <div>
                  <p className="font-mono text-caption text-ink">{token}</p>
                  <p className="text-caption text-muted">
                    {size}, {use}
                  </p>
                </div>
                <p className={`${token} ${family} text-ink`}>Learning robot metareasoning</p>
              </div>
            ))}
            <div className="grid gap-1 md:grid-cols-[12rem_1fr] md:gap-6">
              <div>
                <p className="font-mono text-caption text-ink">quote</p>
                <p className="text-caption text-muted">a verbatim line from the paper</p>
              </div>
              <p className="quote text-reading">
                “The budget adapts to the difficulty of each input rather than to the average.”
              </p>
            </div>
            <div className="grid gap-1 md:grid-cols-[12rem_1fr] md:gap-6">
              <div>
                <p className="font-mono text-caption text-ink">eyebrow</p>
                <p className="text-caption text-muted">section labels in panes</p>
              </div>
              <p className="eyebrow">Highlights</p>
            </div>
          </div>
        </Part>

        <Part
          title="Space and size"
          intro="A 4 px grid for spacing. Control sizes follow the density setting; nothing you can click is ever under 24 px."
        >
          <div className="grid gap-3">
            <SizeBar
              token="control-sm"
              use="dense rows, small toggles, checkboxes"
              className="h-control-sm"
            />
            <SizeBar token="control" use="buttons, fields, toolbar icons" className="h-control" />
            <SizeBar
              token="control-lg"
              use="top bar and primary actions"
              className="h-control-lg"
            />
            <SizeBar token="row" use="list and table rows" className="h-row" />
          </div>
          <div className="flex flex-wrap items-end gap-3 pt-2">
            {[1, 2, 3, 4, 6, 8, 12, 16].map((n) => (
              <div key={n} className="grid justify-items-center gap-1">
                <span className="bg-accent" style={{ width: n * 4, height: n * 4 }} />
                <span className="font-mono text-caption text-muted">{n * 4}</span>
              </div>
            ))}
          </div>
        </Part>

        <Part
          title="Buttons"
          intro="One primary action in view at a time. Secondary for the rest, ghost inside toolbars, danger only for deleting. Small actions are icon buttons, never small text buttons. A running action shows a spinner on the button that started it."
        >
          <div className="grid gap-4">
            {(["primary", "secondary", "ghost", "danger"] as const).map((variant) => (
              <div key={variant} className="flex flex-wrap items-center gap-3">
                <span className="w-24 font-mono text-caption text-muted">{variant}</span>
                <Button variant={variant}>Medium</Button>
                <Button
                  variant={variant}
                  size="lg"
                  icon={variant === "danger" ? Trash2 : ArrowRight}
                >
                  With icon
                </Button>
                <Button variant={variant} disabled>
                  Disabled
                </Button>
              </div>
            ))}
            <div className="flex flex-wrap items-center gap-3">
              <span className="w-24 font-mono text-caption text-muted">loading</span>
              <Button
                variant="primary"
                icon={Sparkles}
                loading={busy}
                onClick={() => {
                  setBusy(true);
                  window.setTimeout(() => setBusy(false), 2000);
                }}
              >
                {busy ? "Building map" : "Build map"}
              </Button>
            </div>
          </div>
        </Part>

        <Part
          title="Icon buttons and toolbars"
          intro="Every icon button has a name, read aloud and shown as a tooltip with its shortcut. Hover waits half a second; keyboard focus shows it at once; Esc hides it. In a toolbar, arrow keys move between buttons."
        >
          <div className="flex flex-wrap items-center gap-6">
            <div className="flex items-center gap-2">
              <IconButton icon={Search} label="Search the paper" shortcut="Ctrl K" size="sm" />
              <IconButton icon={Search} label="Search the paper" />
              <IconButton icon={Search} label="Search the paper" shortcut="Ctrl K" size="lg" />
            </div>
            <IconButton
              icon={ListTree}
              label="Outline"
              shortcut="O"
              pressed={pressed}
              onClick={() => setPressed(!pressed)}
            />
            <IconButton icon={Trash2} label="Delete" danger />
            <IconButton icon={Trash2} label="Delete" danger disabled />
            <Toolbar label="Zoom" className="border border-line-strong bg-surface p-0.5">
              <IconButton icon={Minus} label="Zoom out" shortcut="-" />
              <span className="w-12 text-center font-mono text-caption text-muted tabular-nums">
                120%
              </span>
              <IconButton icon={Plus} label="Zoom in" shortcut="+" />
            </Toolbar>
          </div>
        </Part>

        <Part title="Fields and choices">
          <div className="grid gap-6 md:grid-cols-2">
            <TextField
              label="arXiv link or id"
              placeholder="2401.01234"
              hint="Paste a link or type an id."
            />
            <div className="grid content-start gap-1.5">
              <Label>Search</Label>
              <SearchField label="Find a paper" />
            </div>
            <div className="grid content-start gap-2">
              <Label>Checkbox</Label>
              <Checkbox checked={mainOnly} onChange={(e) => setMainOnly(e.target.checked)}>
                Main points only
              </Checkbox>
            </div>
            <div className="grid content-start gap-2">
              <Label>Segmented control</Label>
              <SegmentedControl
                label="View"
                value={view}
                onChange={setView}
                options={[
                  { value: "map", label: "Map", icon: ListTree },
                  { value: "both", label: "Both" },
                  { value: "pdf", label: "PDF", icon: FileText },
                ]}
              />
            </div>
          </div>
        </Part>

        <Part
          title="Status and waiting"
          intro="Under a second, show nothing. Up to ten seconds, a skeleton in the shape of what is coming, or a spinner on the action. Longer, a bar that names the stage. Status always says itself in words, not only colour, and the normal state shows nothing: a paper without a map has no badge."
        >
          <div className="grid gap-8 md:grid-cols-2">
            <div className="grid content-start gap-3">
              <Label>Badges</Label>
              <div className="flex flex-wrap gap-2">
                <Badge tone="accent">Mapping</Badge>
                <Badge tone="success">Map ready</Badge>
                <Badge tone="warning">Unverified</Badge>
                <Badge tone="danger">Failed</Badge>
              </div>
            </div>
            <div className="grid content-start gap-4">
              <Label>Progress</Label>
              <Progress
                label="Building the map"
                value={0.62}
                stage="Checking claims against the text"
              />
              <Progress label="Reading the PDF" stage="Reading the PDF" />
              <Spinner label="Saving" />
            </div>
            <div className="grid content-start gap-3">
              <Label>Skeleton</Label>
              <Loading label="Loading your library">
                <div className="grid gap-2.5">
                  {[80, 64, 72].map((w) => (
                    <div key={w} className="flex items-center gap-3">
                      <Skeleton className="size-4" />
                      <Skeleton className="h-3" style={{ width: `${w}%` }} />
                    </div>
                  ))}
                </div>
              </Loading>
            </div>
            <div className="grid content-start gap-3">
              <Label>Keys</Label>
              <p className="flex items-center gap-2 text-ui">
                Search with <Kbd>Ctrl K</Kbd> or <Kbd>/</Kbd>
              </p>
            </div>
          </div>
        </Part>

        <Part
          title="Layers and motion"
          intro="Popovers, menus, tooltips and dialogs float on a soft shadow; nothing else has one. Whatever appears or leaves fades and lifts over 120 to 200 ms, panes slide, and sections fold. Reduced motion turns all of it off."
        >
          <div className="grid gap-8 md:grid-cols-2">
            <div className="grid content-start justify-items-start gap-3">
              <Label>Popover</Label>
              <Button
                popoverTarget="demo-popover"
                className="tooltip-anchor"
                style={{ "--anchor": "--demo-popover" } as CSSProperties}
              >
                Open a popover
              </Button>
              <div
                id="demo-popover"
                popover="auto"
                style={{ "--anchor": "--demo-popover" } as CSSProperties}
                className="anchored w-64 rounded-md border border-line-strong bg-surface p-4 text-ui text-body"
              >
                Esc or a click outside closes it.
              </div>
            </div>
            <div className="grid content-start justify-items-start gap-3">
              <Label>Enter and leave</Label>
              <Button onClick={() => setShown(!shown)}>
                {shown ? "Hide the box" : "Show the box"}
              </Button>
              <div className="h-16 w-full">
                <Presence show={shown}>
                  <div className="grid h-16 place-items-center border border-line-strong bg-surface text-ui">
                    Hello
                  </div>
                </Presence>
              </div>
            </div>
            <div className="grid content-start gap-3 md:col-span-2">
              <Label>Tabs</Label>
              <div className="h-10 border border-line bg-subtle">
                <TabBar
                  label="Demo tabs"
                  tabs={tabs}
                  active={tab}
                  onSelect={setTab}
                  onClose={(id) => {
                    setTabs(tabs.filter((t) => t.id !== id));
                    if (tab === id) setTab("library");
                  }}
                />
              </div>
            </div>
            <div className="grid content-start gap-3 md:col-span-2">
              <Label>Resizable pane</Label>
              <div className="flex h-32 border border-line">
                <Pane
                  label="demo pane"
                  width={pane}
                  onWidth={setPane}
                  min={140}
                  max={420}
                  edge="right"
                >
                  <div className="grid h-full place-items-center bg-subtle text-caption text-muted">
                    {pane} px; drag the edge or use the arrow keys
                  </div>
                </Pane>
                <div className="grid flex-1 place-items-center text-caption text-muted">
                  Content
                </div>
              </div>
            </div>
          </div>
        </Part>

        <Part
          title="Empty states and sections"
          intro="An empty place says why it is empty and offers the one thing to do. Panes are built from sections that fold away, as in Zotero's item pane."
        >
          <div className="grid gap-6 md:grid-cols-2">
            <div className="border border-line-strong bg-surface">
              <EmptyState
                icon={Upload}
                title="Your library is empty"
                action={
                  <Button variant="primary" icon={Plus}>
                    Add papers
                  </Button>
                }
              >
                Drop PDFs anywhere, paste an arXiv link, or import from Zotero.
              </EmptyState>
            </div>
            <div className="border border-line-strong bg-surface py-1">
              <Section
                title="Highlights"
                count={12}
                actions={<IconButton icon={Highlighter} label="Add a highlight" size="sm" />}
              >
                <p className="text-ui text-body">Twelve marks, four of them yours.</p>
              </Section>
              <Section title="Folders" count={2} defaultOpen={false}>
                <p className="text-ui text-body">MPHIL, edge-intelligence</p>
              </Section>
              <Section
                title="Details"
                actions={<IconButton icon={Settings} label="Choose fields" size="sm" />}
              >
                <p className="flex items-center gap-2 text-ui text-body">
                  <Bookmark className="size-4 text-icon" strokeWidth={1.75} aria-hidden />
                  83 pages, added 12 December
                </p>
              </Section>
            </div>
          </div>
        </Part>
      </div>
    </main>
  );
}
