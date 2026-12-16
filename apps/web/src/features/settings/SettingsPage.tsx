"use client";

import {
  Activity,
  AudioLines,
  BookMarked,
  Cpu,
  type LucideIcon,
  Palette,
  Plug,
} from "lucide-react";
import { type KeyboardEvent, useEffect, useState } from "react";
import { ProviderLogo } from "@/components/ProviderLogo";
import { Checkbox } from "@/components/ui/Checkbox";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { usePoll } from "@/hooks/usePoll";
import { useTheme } from "@/hooks/useTheme";
import { api, explain } from "@/lib/api";
import { type Density, useDensity } from "@/stores/density";
import { useReading } from "@/stores/reading";
import { BUILT_IN, useSpeechHealth } from "@/stores/speech";
import { type ThemeChoice, useThemeChoice } from "@/stores/theme";
import type { AppStatus, ModelChoice } from "@/types/library";
import { Agents } from "./Agents";
import { tokens } from "./format";
import { Look } from "./Look";
import { Providers } from "./Providers";
import { Row } from "./parts";
import { VoiceSettings } from "./Voice";
import { ZoteroImport } from "./ZoteroImport";

const THEMES: { value: ThemeChoice; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

type Tab = "models" | "voice" | "connections" | "zotero" | "appearance" | "status";

const TABS: [Tab, string, LucideIcon][] = [
  ["models", "Models", Cpu],
  ["voice", "Voice", AudioLines],
  ["connections", "Connections", Plug],
  ["zotero", "Zotero", BookMarked],
  ["appearance", "Appearance", Palette],
  ["status", "Status", Activity],
];

// Older links name a part of a tab.
const ALIASES: Record<string, Tab> = { providers: "connections", agents: "connections" };

const tabFromHash = (): Tab => {
  const hash = window.location.hash.slice(1);
  return ALIASES[hash] ?? TABS.find(([t]) => t === hash)?.[0] ?? "models";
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

const Choice = ({
  group,
  logo,
  label,
  note,
  checked,
  onPick,
}: {
  group: string;
  logo?: string;
  label: string;
  note?: string;
  checked: boolean;
  onPick: () => void;
}) => (
  <label className="flex min-h-row cursor-pointer items-center gap-3 rounded-sm px-2 text-ui text-ink hover:bg-hover has-checked:bg-selected">
    <input
      type="radio"
      name={group}
      className="size-4 cursor-pointer"
      checked={checked}
      onChange={onPick}
    />
    {logo && <ProviderLogo id={logo} name={label} />}
    <span className="flex-1">{label}</span>
    {note && <span className="text-caption text-muted">{note}</span>}
  </label>
);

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
  const [tab, setTab] = useState<Tab>("models");
  useEffect(() => {
    const follow = () => setTab(tabFromHash());
    follow();
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);
  const open = (next: Tab) => {
    setTab(next);
    window.history.replaceState(null, "", `#${next}`);
  };

  const [picked, setPicked] = useState<string | null>(null);
  const [chatPicked, setChatPicked] = useState<string | null | undefined>(undefined);
  const [autoMap, setAutoMap] = useState<boolean | null>(null);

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
            <div className="grid gap-8">
              <section>
                <h2 className="eyebrow mb-2">Maps</h2>
                <Models status={status.data} model={picked ?? status.data.model} onPick={pick} />
                <Checkbox
                  className="mt-3 px-2"
                  checked={autoMap ?? status.data.auto_map ?? false}
                  onChange={(e) => toggleAutoMap(e.target.checked)}
                >
                  Map new papers automatically
                </Checkbox>
              </section>
              <section>
                <h2 className="eyebrow mb-2">Chat</h2>
                <Answerers
                  status={status.data}
                  model={chatPicked === undefined ? (status.data.chat_model ?? null) : chatPicked}
                  onPick={pickChat}
                />
              </section>
            </div>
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
            </div>
          )}

          {tab === "zotero" && <ZoteroImport />}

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
            <ul className="divide-y divide-line border-y border-line">
              <Service name="Library" up={status.data.database} down="Not running" />
              <Service
                name="Paper parser"
                up={status.data.parser}
                down="Not running: your papers open without sections or references"
              />
              <Service
                name="Model"
                up={status.data.model_ready}
                down="Not answering: you can't build new maps"
              />
              <Service
                name="Speech"
                up={Boolean(speech?.ready || speech?.speech?.ready)}
                down={
                  BUILT_IN && speech
                    ? "Not downloaded: you can get it under Voice"
                    : "Not running: you can't dictate or listen"
                }
              />
            </ul>
          )}
        </div>
      </div>
    </main>
  );
}

function Models({
  status,
  model,
  onPick,
}: {
  status: AppStatus;
  model: string;
  onPick: (ref: string) => void;
}) {
  const models = status.choices.filter((c) => !c.agent);
  const listed = models.some((c) => c.ref === model);
  return (
    <div role="radiogroup" aria-label="Mapping model" className="grid gap-0.5">
      {!listed && (
        <Choice group="model" label={model} note="Not answering" checked onPick={() => {}} />
      )}
      {models.map((c) => (
        <Choice
          key={c.ref}
          group="model"
          logo={c.ref}
          label={c.name}
          note={[
            c.local ? "Local, free" : `${c.provider}, paid`,
            c.context_window ? `${tokens(c.context_window)} context` : null,
          ]
            .filter(Boolean)
            .join(" · ")}
          checked={c.ref === model}
          onPick={() => onPick(c.ref)}
        />
      ))}
    </div>
  );
}

const noteFor = (c: AppStatus["choices"][number]) =>
  c.agent
    ? "Agent, uses its own account"
    : [
        c.local ? "Local, free" : `${c.provider}, paid`,
        c.context_window ? `${tokens(c.context_window)} context` : null,
      ]
        .filter(Boolean)
        .join(" · ");

function Answerers({
  status,
  model,
  onPick,
}: {
  status: AppStatus;
  model: string | null;
  onPick: (ref: string | null) => void;
}) {
  const owner = model?.slice(0, model.indexOf(":"));
  // An agent's own model is chosen in the chat; here it counts as that agent.
  const agentModel = (c: ModelChoice) =>
    Boolean(c.agent) && c.ref !== model && c.ref.startsWith(`${owner}:`);
  const listed = model === null || status.choices.some((c) => c.ref === model || agentModel(c));
  return (
    <div role="radiogroup" aria-label="Chat model" className="grid gap-0.5">
      <Choice
        group="chat-model"
        logo={status.model}
        label="Same as mapping model"
        checked={model === null}
        onPick={() => onPick(null)}
      />
      {!listed && model && (
        <Choice group="chat-model" label={model} note="Not answering" checked onPick={() => {}} />
      )}
      {status.choices.map((c) => (
        <Choice
          key={c.ref}
          group="chat-model"
          logo={c.ref}
          label={c.name}
          note={agentModel(c) && model ? model.slice(model.indexOf(":") + 1) : noteFor(c)}
          checked={c.ref === model || agentModel(c)}
          onPick={() => onPick(c.ref)}
        />
      ))}
    </div>
  );
}
