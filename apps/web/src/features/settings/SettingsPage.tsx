"use client";

import { Activity, AudioLines, Cpu, type LucideIcon, Palette, Plug } from "lucide-react";
import { type KeyboardEvent, useEffect, useState } from "react";
import { Checkbox } from "@/components/ui/Checkbox";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { usePoll } from "@/hooks/usePoll";
import { useTheme } from "@/hooks/useTheme";
import { api, explain } from "@/lib/api";
import { type Density, useDensity } from "@/stores/density";
import { useReading } from "@/stores/reading";
import { BUILT_IN, useSpeechHealth } from "@/stores/speech";
import { type ThemeChoice, useThemeChoice } from "@/stores/theme";
import type { AppStatus } from "@/types/library";
import { Agents } from "./Agents";
import { Look } from "./Look";
import { ModelTable } from "./ModelTable";
import { Providers } from "./Providers";
import { Row } from "./parts";
import { VoiceSettings } from "./Voice";
import { ZoteroImport } from "./ZoteroImport";

const THEMES: { value: ThemeChoice; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

type Tab = "appearance" | "voice" | "connections" | "models" | "status";

const TABS: [Tab, string, LucideIcon][] = [
  ["appearance", "Appearance", Palette],
  ["voice", "Voice", AudioLines],
  ["connections", "Connections", Plug],
  ["models", "Models", Cpu],
  ["status", "Status", Activity],
];

// Links may name a part of a tab, by its section's id.
const PARTS: Record<string, Tab> = {
  providers: "connections",
  agents: "connections",
  zotero: "connections",
};

const tabFromHash = (): Tab => {
  const hash = window.location.hash.slice(1);
  return PARTS[hash] ?? TABS.find(([t]) => t === hash)?.[0] ?? "appearance";
};

const Service = ({ name, up, down }: { name: string; up: boolean; down: string }) => (
  <li className="flex items-baseline gap-3 py-3 text-ui">
    <span
      aria-hidden
      className={`size-2 shrink-0 self-center rounded-full ${up ? "bg-accent" : "border border-ink"}`}
    />
    <span className="w-36 shrink-0 text-ink">{name}</span>
    <span className="text-muted">{up ? "Running" : down}</span>
  </li>
);

type Reader = NonNullable<AppStatus["reader"]>;

const READERS: { value: Reader; label: string }[] = [
  { value: "local", label: "Built in" },
  { value: "grobid", label: "GROBID" },
];

const DENSITIES: { value: Density; label: string }[] = [
  { value: "comfortable", label: "Comfortable" },
  { value: "compact", label: "Compact" },
];

export function SettingsPage() {
  useTheme();
  const theme = useThemeChoice((s) => s.theme);
  const density = useDensity((s) => s.density);
  const timing = useReading((s) => s.on);
  const speech = useSpeechHealth();
  const status = usePoll(api.status, () => 5000);
  const [problem, setProblem] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("appearance");
  useEffect(() => {
    const follow = () => setTab(tabFromHash());
    follow();
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);
  useEffect(() => {
    const part = window.location.hash.slice(1);
    const section = PARTS[part] === tab ? document.getElementById(part) : null;
    const panel = document.getElementById("settings-panel");
    if (!section || !panel) return;
    // The sections above load after it and push it down, so it is kept in view until they settle.
    const sized = new ResizeObserver(() => section.scrollIntoView());
    const stop = () => {
      sized.disconnect();
      clearTimeout(timer);
      for (const e of ["wheel", "pointerdown", "keydown"]) window.removeEventListener(e, stop);
    };
    const timer = setTimeout(stop, 3000);
    for (const e of ["wheel", "pointerdown", "keydown"]) window.addEventListener(e, stop);
    sized.observe(panel);
    return stop;
  }, [tab]);
  const open = (next: Tab) => {
    setTab(next);
    window.history.replaceState(null, "", `#${next}`);
  };

  const [picked, setPicked] = useState<string | null>(null);
  const [chatPicked, setChatPicked] = useState<string | null | undefined>(undefined);
  const [autoMap, setAutoMap] = useState<boolean | null>(null);
  const [reader, setReader] = useState<Reader | null>(null);

  const pickReader = async (next: Reader) => {
    setProblem(null);
    setReader(next);
    try {
      await api.setReader(next);
    } catch (e) {
      setProblem(explain(e));
    }
    setReader(null);
    status.refresh();
  };

  const toggleAutoMap = async (on: boolean) => {
    setProblem(null);
    setAutoMap(on);
    try {
      await api.setAutoMap(on);
    } catch (e) {
      setAutoMap(null);
      setProblem(explain(e));
    }
    status.refresh();
  };

  const pick = async (model: string) => {
    setProblem(null);
    setPicked(model);
    try {
      await api.setModel(model);
    } catch (e) {
      setPicked(null);
      setProblem(explain(e));
    }
    status.refresh();
  };

  // A connection removed may take the chosen model with it, so the server's choice wins again.
  const changed = () => {
    setPicked(null);
    setChatPicked(undefined);
    status.refresh();
  };

  const pickChat = async (model: string | null) => {
    setProblem(null);
    setChatPicked(model);
    try {
      await api.setChatModel(model);
    } catch (e) {
      setChatPicked(undefined);
      setProblem(explain(e));
    }
    status.refresh();
  };

  const maps = picked ?? status.data?.model ?? "";
  const chat = chatPicked === undefined ? (status.data?.chat_model ?? null) : chatPicked;

  const keys = (e: KeyboardEvent, i: number) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = TABS[(i + step + TABS.length) % TABS.length]?.[0];
    if (!next) return;
    open(next);
    document.getElementById(`settings-tab-${next}`)?.focus();
  };

  return (
    <main className="h-full overflow-y-auto">
      <div className="mx-auto grid max-w-4xl grid-cols-1 gap-8 px-5 py-10 md:grid-cols-[11rem_1fr]">
        <div>
          <h1 className="mb-5 px-2 text-display leading-tight">Settings</h1>
          <div
            role="tablist"
            aria-label="Settings"
            aria-orientation="vertical"
            className="flex gap-0.5 overflow-x-auto md:flex-col"
          >
            {TABS.map(([value, label, Icon], i) => (
              <button
                key={value}
                id={`settings-tab-${value}`}
                type="button"
                role="tab"
                aria-selected={tab === value}
                aria-controls="settings-panel"
                tabIndex={tab === value ? 0 : -1}
                onClick={() => open(value)}
                onKeyDown={(e) => keys(e, i)}
                className="flex h-control shrink-0 items-center gap-2.5 rounded-sm px-2 text-left text-ui text-body hover:bg-hover hover:text-ink aria-selected:bg-selected aria-selected:text-accent"
              >
                <Icon className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
                {label}
              </button>
            ))}
          </div>
        </div>

        <div
          id="settings-panel"
          role="tabpanel"
          aria-labelledby={`settings-tab-${tab}`}
          className="min-w-0 md:pt-[3.75rem]"
        >
          {(status.error || problem) && (
            <p
              role="alert"
              className="mb-6 rounded-md border border-line-strong bg-surface px-4 py-3 text-ui text-ink"
            >
              {problem ?? explain(status.error)}
            </p>
          )}

          {tab === "models" && status.data && (
            <section>
              <div className="mb-4 grid justify-items-start px-2">
                <Checkbox
                  checked={chat === null}
                  onChange={(e) => pickChat(e.target.checked ? null : maps)}
                >
                  Chat with the mapping model
                </Checkbox>
                <Checkbox
                  checked={autoMap ?? status.data.auto_map ?? false}
                  onChange={(e) => toggleAutoMap(e.target.checked)}
                >
                  Map new papers automatically
                </Checkbox>
              </div>
              <ModelTable
                status={status.data}
                maps={maps}
                chat={chat ?? maps}
                onPick={(use, ref) => (use === "maps" ? pick(ref) : pickChat(ref))}
              />
            </section>
          )}

          {tab === "voice" && <VoiceSettings />}

          {tab === "connections" && (
            <div className="grid gap-8">
              <section id="providers">
                <h2 className="eyebrow mb-2">Providers</h2>
                <Providers onChange={changed} />
              </section>
              <section id="agents">
                <h2 className="eyebrow mb-2">Agents</h2>
                <Agents onChange={changed} />
              </section>
              <section id="zotero">
                <h2 className="eyebrow mb-2">Zotero</h2>
                <ZoteroImport />
              </section>
            </div>
          )}

          {tab === "appearance" && (
            <section className="grid gap-1">
              <Row label="Theme">
                <SegmentedControl
                  label="Theme"
                  size="sm"
                  options={THEMES}
                  value={theme}
                  onChange={(t) => useThemeChoice.getState().setTheme(t)}
                />
              </Row>
              <Row label="Density">
                <SegmentedControl
                  label="Density"
                  size="sm"
                  options={DENSITIES}
                  value={density}
                  onChange={(d) => useDensity.getState().setDensity(d)}
                />
              </Row>
              <Row label="Reading">
                <Checkbox
                  checked={timing}
                  onChange={(e) => useReading.getState().setOn(e.target.checked)}
                >
                  Time my reading and show it in the status bar
                </Checkbox>
              </Row>
              <Look />
            </section>
          )}

          {tab === "status" && status.data && (
            <section className="grid gap-4">
              <Row label="Read new PDFs with">
                <SegmentedControl
                  label="Read new PDFs with"
                  size="sm"
                  options={READERS}
                  value={reader ?? status.data.reader ?? "local"}
                  onChange={pickReader}
                />
              </Row>
              <ul className="divide-y divide-line border-y border-line">
                <Service name="Library" up={status.data.database} down="Not running" />
                {status.data.reader === "local" && (
                  <Service
                    name="PDF reader"
                    up={status.data.reader_ready ?? false}
                    down="Downloads once with the next paper (37 MB)"
                  />
                )}
                <Service
                  name="GROBID"
                  up={status.data.parser}
                  down={
                    status.data.reader === "local"
                      ? "Not running: used only when the built-in reader fails"
                      : "Not running: papers open without sections or references"
                  }
                />
                <Service
                  name="Model"
                  up={status.data.model_ready}
                  down="Not answering: new maps can't be built"
                />
                <Service
                  name="Speech"
                  up={Boolean(speech?.ready || speech?.speech?.ready)}
                  down={
                    BUILT_IN && speech
                      ? "Not downloaded: download it under Voice"
                      : "Not running: dictation and reading aloud are off"
                  }
                />
              </ul>
            </section>
          )}
        </div>
      </div>
    </main>
  );
}
