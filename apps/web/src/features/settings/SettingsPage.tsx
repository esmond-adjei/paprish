"use client";

import { useState } from "react";
import { usePoll } from "@/hooks/usePoll";
import { useTheme } from "@/hooks/useTheme";
import { api, explain } from "@/lib/api";
import { type Density, useDensity } from "@/stores/density";
import { type ThemeChoice, useThemeChoice } from "@/stores/theme";
import type { AppStatus } from "@/types/library";
import { tokens } from "./format";
import { Providers } from "./Providers";
import { ZoteroImport } from "./ZoteroImport";

const THEMES: [ThemeChoice, string][] = [
  ["system", "Same as my computer"],
  ["light", "Light"],
  ["dark", "Dark"],
];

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
  label,
  note,
  checked,
  onPick,
}: {
  group: string;
  label: string;
  note?: string;
  checked: boolean;
  onPick: () => void;
}) => (
  <label className="flex min-h-row cursor-pointer items-center gap-3 px-2 text-ui text-ink hover:bg-hover has-checked:bg-selected">
    <input
      type="radio"
      name={group}
      className="size-4 cursor-pointer accent-(--accent)"
      checked={checked}
      onChange={onPick}
    />
    <span className="flex-1">{label}</span>
    {note && <span className="text-caption text-muted">{note}</span>}
  </label>
);

const DENSITIES: [Density, string, string][] = [
  ["comfortable", "Comfortable", "Larger rows and buttons"],
  ["compact", "Compact", "More papers on screen"],
];

export function SettingsPage() {
  useTheme();
  const theme = useThemeChoice((s) => s.theme);
  const density = useDensity((s) => s.density);
  const status = usePoll(api.status, () => 5000);
  const [problem, setProblem] = useState<string | null>(null);

  const [picked, setPicked] = useState<string | null>(null);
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

  return (
    <main className="h-full overflow-y-auto">
      <div className="mx-auto max-w-2xl px-5 py-12">
        <h1 className="text-display leading-tight">Settings</h1>
        {(status.error || problem) && (
          <p
            role="alert"
            className="mt-5 border border-line-strong bg-surface px-4 py-3 text-ui text-ink"
          >
            {problem ?? explain(status.error)}
          </p>
        )}

        <h2 className="eyebrow mt-10 mb-2">Model that builds maps</h2>
        {status.data && (
          <Models status={status.data} model={picked ?? status.data.model} onPick={pick} />
        )}
        {status.data && (
          <label className="mt-4 flex cursor-pointer items-start gap-3 px-2 py-2 text-ui text-ink">
            <input
              type="checkbox"
              className="mt-0.5 size-4 cursor-pointer accent-(--accent)"
              checked={autoMap ?? status.data.auto_map ?? false}
              onChange={(e) => toggleAutoMap(e.target.checked)}
            />
            <span>
              Build the map as soon as a paper is added
              <span className="block text-caption text-muted">
                Off: a paper is ready to read in seconds, and you build its map when you want one.
                Leave it off when adding many papers at once.
              </span>
            </span>
          </label>
        )}

        <h2 id="providers" className="eyebrow mt-10 mb-2 scroll-mt-6">
          Your own providers
        </h2>
        <p className="mb-3 text-ui text-muted">
          Connect a provider with your own API key, then choose which of its models join the list
          above.
        </p>
        <Providers onChange={status.refresh} />

        <h2 id="zotero" className="eyebrow mt-10 mb-2 scroll-mt-6">
          Zotero
        </h2>
        <ZoteroImport />

        <h2 className="eyebrow mt-10 mb-2">Appearance</h2>
        <div className="divide-y divide-line border-y border-line">
          {THEMES.map(([value, label]) => (
            <Choice
              key={value}
              group="theme"
              label={label}
              checked={theme === value}
              onPick={() => useThemeChoice.getState().setTheme(value)}
            />
          ))}
        </div>
        <div className="mt-4 divide-y divide-line border-y border-line">
          {DENSITIES.map(([value, label, note]) => (
            <Choice
              key={value}
              group="density"
              label={label}
              note={note}
              checked={density === value}
              onPick={() => useDensity.getState().setDensity(value)}
            />
          ))}
        </div>

        <h2 className="eyebrow mt-10 mb-2">What is running</h2>
        {status.data && (
          <ul className="divide-y divide-line border-y border-line">
            <Service
              name="Library"
              up={status.data.database}
              down="Not running. Papers cannot be opened until it is back."
            />
            <Service
              name="Paper parser"
              up={status.data.parser}
              down="Not running. New papers still open, without sections or references."
            />
            <Service
              name="Model"
              up={status.data.model_ready}
              down="Not answering. You can read and highlight, but new maps will fail."
            />
          </ul>
        )}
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
  const listed = status.choices.some((c) => c.ref === model);
  return (
    <>
      <div className="divide-y divide-line border-y border-line">
        {!listed && (
          <Choice group="model" label={model} note="Not answering" checked onPick={() => {}} />
        )}
        {status.choices.map((c) => (
          <Choice
            key={c.ref}
            group="model"
            label={c.name}
            note={[
              c.local ? "Your own server, free" : `${c.provider}, costs money per paper`,
              c.context_window ? `${tokens(c.context_window)} context` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
            checked={c.ref === model}
            onPick={() => onPick(c.ref)}
          />
        ))}
      </div>
      <p className="mt-2.5 text-caption text-muted">
        Used for new papers and new maps. Maps you already have stay as they are.
      </p>
    </>
  );
}
