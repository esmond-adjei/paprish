"use client";

import { useState } from "react";
import { ProviderLogo } from "@/components/ProviderLogo";
import { usePoll } from "@/hooks/usePoll";
import { useTheme } from "@/hooks/useTheme";
import { api, explain } from "@/lib/api";
import { type Density, useDensity } from "@/stores/density";
import { type ThemeChoice, useThemeChoice } from "@/stores/theme";
import { useVoice } from "@/stores/voice";
import type { AppStatus, ModelChoice } from "@/types/library";
import { Agents } from "./Agents";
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
  <label className="flex min-h-row cursor-pointer items-center gap-3 px-2 text-ui text-ink hover:bg-hover has-checked:bg-selected">
    <input
      type="radio"
      name={group}
      className="size-4 cursor-pointer accent-(--accent)"
      checked={checked}
      onChange={onPick}
    />
    {logo && <ProviderLogo id={logo} name={label} />}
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
  const speakSpoken = useVoice((s) => s.speakSpoken);
  const status = usePoll(api.status, () => 5000);
  const [problem, setProblem] = useState<string | null>(null);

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

  return (
    <main className="h-full overflow-y-auto">
      <div className="mx-auto max-w-2xl px-5 py-12">
        <h1 className="text-display leading-tight">Settings</h1>
        {(status.error || problem) && (
          <p
            role="alert"
            className="mt-5 rounded-md border border-line-strong bg-surface px-4 py-3 text-ui text-ink"
          >
            {problem ?? explain(status.error)}
          </p>
        )}

        <h2 className="eyebrow mt-10 mb-2">Mapping model</h2>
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
              Map new papers automatically
              <span className="block text-caption text-muted">
                Off: papers open in seconds and you map them when you like. Best off when adding
                many at once.
              </span>
            </span>
          </label>
        )}

        <h2 className="eyebrow mt-10 mb-2">Chat model</h2>
        {status.data && (
          <Answerers
            status={status.data}
            model={chatPicked === undefined ? (status.data.chat_model ?? null) : chatPicked}
            onPick={pickChat}
          />
        )}
        <label className="mt-4 flex cursor-pointer items-start gap-3 px-2 py-2 text-ui text-ink">
          <input
            type="checkbox"
            className="mt-0.5 size-4 cursor-pointer accent-(--accent)"
            checked={speakSpoken}
            onChange={(e) => useVoice.getState().setSpeakSpoken(e.target.checked)}
          />
          <span>
            Read the answer aloud when you ask by voice
            <span className="block text-caption text-muted">
              Needs the speech service on this computer. Any answer can also be read aloud from its
              speaker button.
            </span>
          </span>
        </label>

        <h2 id="providers" className="eyebrow mt-10 mb-2 scroll-mt-6">
          Providers
        </h2>
        <p className="mb-3 text-ui text-muted">
          Use your own API key, then pick which of its models to list above.
        </p>
        <Providers onChange={changed} />

        <h2 id="agents" className="eyebrow mt-10 mb-2 scroll-mt-6">
          Agents
        </h2>
        <p className="mb-3 text-ui text-muted">
          Claude Code, Codex, OpenCode and other ACP agents can chat with their own models.
        </p>
        <Agents onChange={changed} />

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

        <h2 className="eyebrow mt-10 mb-2">Status</h2>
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
  const models = status.choices.filter((c) => !c.agent);
  const listed = models.some((c) => c.ref === model);
  return (
    <>
      <div
        role="radiogroup"
        aria-label="Mapping model"
        className="divide-y divide-line border-y border-line"
      >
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
      <p className="mt-2.5 text-caption text-muted">
        Applies to new maps. Existing maps stay as they are.
      </p>
    </>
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
    <>
      <div
        role="radiogroup"
        aria-label="Chat model"
        className="divide-y divide-line border-y border-line"
      >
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
      <p className="mt-2.5 text-caption text-muted">
        Used in paper chats and library questions. Pick an agent's own models from the chat's model
        menu.
      </p>
    </>
  );
}
