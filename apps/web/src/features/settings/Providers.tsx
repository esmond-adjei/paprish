"use client";

import { ExternalLink, Pencil, Plus, Trash2 } from "lucide-react";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { ProviderLogo } from "@/components/ProviderLogo";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { SearchField, TextField } from "@/components/ui/Field";
import { IconButton } from "@/components/ui/IconButton";
import { Spinner } from "@/components/ui/Loading";
import { api, explain } from "@/lib/api";
import type {
  ProviderConnection,
  ProviderModel,
  ProviderPreset,
  ProvidersOut,
} from "@/types/library";
import { tokens } from "./format";

/** Providers connected with the user's own keys, and which of their models the model list offers. */
export function Providers({ onChange }: { onChange: () => void }) {
  const [data, setData] = useState<ProvidersOut | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [editing, setEditing] = useState<ProviderConnection | "new" | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  useEffect(() => {
    api.providers().then(setData, (e) => setProblem(explain(e)));
  }, []);

  const saved = (next: ProvidersOut) => {
    setData(next);
    setEditing(null);
    onChange();
  };

  const remove = async (id: string) => {
    setProblem(null);
    try {
      await api.disconnect(id);
      setData((d) => d && { ...d, connections: d.connections.filter((c) => c.id !== id) });
      setRemoving(null);
      onChange();
    } catch (e) {
      setProblem(explain(e));
    }
  };

  if (!data) return problem ? <p className="text-ui text-muted">{problem}</p> : <Spinner />;
  const label = (id: string) => data.presets.find((p) => p.id === id)?.label ?? id;

  return (
    <div className="grid gap-3">
      {data.connections.length > 0 && (
        <ul className="divide-y divide-line border-y border-line" aria-label="Connected providers">
          {data.connections.map((c) => (
            <li key={c.id} className="flex min-h-row items-center gap-3 px-2 py-2 text-ui">
              <ProviderLogo id={c.preset} name={c.label} />
              <span className="grid min-w-0 flex-1 gap-0.5">
                <span className="text-ink">{c.label}</span>
                <span className="fade-end text-caption text-muted">
                  {[
                    c.preset === "custom" ? c.base_url : label(c.preset),
                    c.key_hint ? `key ending ${c.key_hint}` : null,
                    `${c.models.length} ${c.models.length === 1 ? "model" : "models"}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              {removing === c.id ? (
                <span className="flex items-center gap-2">
                  <span className="text-caption text-muted">Remove it and its key?</span>
                  <Button variant="danger" onClick={() => void remove(c.id)}>
                    Remove
                  </Button>
                  <Button variant="ghost" onClick={() => setRemoving(null)}>
                    Keep
                  </Button>
                </span>
              ) : (
                <>
                  <IconButton
                    icon={Pencil}
                    label={`Change ${c.label}`}
                    onClick={() => setEditing(c)}
                  />
                  <IconButton
                    icon={Trash2}
                    label={`Remove ${c.label}`}
                    danger
                    onClick={() => setRemoving(c.id)}
                  />
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {problem && (
        <p role="alert" className="text-ui text-ink">
          {problem}
        </p>
      )}
      {editing ? (
        <Connect
          key={editing === "new" ? "new" : editing.id}
          presets={data.presets}
          conn={editing === "new" ? null : editing}
          onSaved={saved}
          onCancel={() => setEditing(null)}
        />
      ) : (
        <div>
          <Button icon={Plus} onClick={() => setEditing("new")}>
            Connect a provider
          </Button>
        </div>
      )}
    </div>
  );
}

function Connect({
  presets,
  conn,
  onSaved,
  onCancel,
}: {
  presets: ProviderPreset[];
  conn: ProviderConnection | null;
  onSaved: (next: ProvidersOut) => void;
  onCancel: () => void;
}) {
  const [presetId, setPresetId] = useState(conn?.preset ?? presets[0]?.id ?? "custom");
  const preset = presets.find((p) => p.id === presetId);
  const custom = presetId === "custom";
  const [name, setName] = useState(conn?.label ?? "");
  const [address, setAddress] = useState(conn?.base_url ?? "");
  const [key, setKey] = useState("");
  const [models, setModels] = useState<ProviderModel[]>(conn?.models ?? []);
  const [chosen, setChosen] = useState<Set<string>>(new Set(conn?.models.map((m) => m.id)));
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState<"find" | "save" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // Counts searches, so an answer for a provider no longer chosen is dropped.
  const search = useRef(0);

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return q
      ? models.filter((m) => m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q))
      : models;
  }, [models, filter]);

  const pickPreset = (id: string) => {
    search.current += 1;
    setPresetId(id);
    // A key belongs to one provider and is never sent to another.
    setKey("");
    setBusy((was) => (was === "find" ? null : was));
    setModels([]);
    setChosen(new Set());
    setProblem(null);
  };

  const find = async () => {
    search.current += 1;
    const mine = search.current;
    setBusy("find");
    setProblem(null);
    try {
      const found = await api.findModels({
        preset: presetId,
        base_url: custom ? address : null,
        api_key: key || null,
        connection: conn?.id ?? null,
      });
      if (mine !== search.current) return;
      setModels(found.models);
      setChosen((was) => new Set([...was].filter((id) => found.models.some((m) => m.id === id))));
      if (!found.models.length) setProblem("No chat models found at this provider.");
    } catch (e) {
      if (mine !== search.current) return;
      setProblem(explain(e));
    }
    setBusy(null);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const [first, ...rest] = models.filter((m) => chosen.has(m.id));
    if (!first) return;
    setBusy("save");
    setProblem(null);
    try {
      onSaved(
        await api.connect(conn?.id ?? null, {
          preset: presetId,
          label: custom ? name : null,
          base_url: custom ? address : null,
          api_key: key || null,
          models: [first, ...rest],
        }),
      );
    } catch (err) {
      setProblem(explain(err));
      setBusy(null);
    }
  };

  const toggle = (id: string) =>
    setChosen((was) => {
      const next = new Set(was);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <form
      onSubmit={save}
      aria-label={conn ? `Change ${conn.label}` : "Connect a provider"}
      className="grid gap-4 rounded-md border border-line p-4"
    >
      <fieldset className="grid gap-1.5" disabled={Boolean(conn)}>
        <legend className="mb-1.5 text-caption text-muted">Provider</legend>
        <div className="grid grid-cols-2 gap-x-4">
          {presets.map((p) => (
            <label
              key={p.id}
              className={`flex min-h-control-sm cursor-pointer items-center gap-2 text-ui text-ink ${p.id === "custom" ? "col-span-2" : ""}`}
            >
              <input
                type="radio"
                name="preset"
                className="size-4 cursor-pointer"
                checked={presetId === p.id}
                onChange={() => pickPreset(p.id)}
              />
              {p.label}
            </label>
          ))}
        </div>
      </fieldset>

      {custom && (
        <>
          <TextField
            label="Name"
            value={name}
            placeholder="My server"
            onChange={(e) => setName(e.target.value)}
          />
          <TextField
            label="Server address"
            value={address}
            placeholder="http://localhost:11434/v1"
            hint="End the address in /v1."
            onChange={(e) => setAddress(e.target.value)}
          />
        </>
      )}

      <div className="grid gap-1.5">
        <TextField
          label={custom ? "API key, if the server asks for one" : "API key"}
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={key}
          placeholder={conn?.key_hint ? `Stored key ending ${conn.key_hint}` : "Paste your key"}
          onChange={(e) => setKey(e.target.value)}
        />
        {preset?.keys_url && (
          <a
            href={preset.keys_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex w-fit items-center gap-1 text-caption text-muted underline hover:text-ink"
          >
            Get a key from {preset.label}
            <ExternalLink className="size-3" strokeWidth={1.75} aria-hidden />
          </a>
        )}
      </div>

      <div className="flex items-center gap-3">
        <Button loading={busy === "find"} disabled={busy !== null} onClick={() => void find()}>
          Find models
        </Button>
        {models.length > 0 && (
          <span className="text-caption text-muted">
            {chosen.size} of {models.length} chosen
          </span>
        )}
      </div>

      {models.length > 0 && (
        <div className="grid gap-2">
          {models.length > 8 && (
            <SearchField
              label="Filter models"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          )}
          <ul
            aria-label="Models"
            className="max-h-80 divide-y divide-line overflow-y-auto border-y border-line"
          >
            {shown.map((m) => (
              <li key={m.id}>
                <Checkbox
                  className="w-full justify-start! px-2 py-1"
                  checked={chosen.has(m.id)}
                  onChange={() => toggle(m.id)}
                >
                  <span className="grid min-w-0 flex-1">
                    <span className="fade-end text-ink">{m.name}</span>
                    {m.name !== m.id && (
                      <span className="fade-end font-mono text-caption text-muted">{m.id}</span>
                    )}
                  </span>
                  {m.context_window && (
                    <span className="shrink-0 text-caption text-muted">
                      {tokens(m.context_window)} context
                    </span>
                  )}
                </Checkbox>
              </li>
            ))}
          </ul>
        </div>
      )}

      {problem && (
        <p role="alert" className="text-ui text-ink">
          {problem}
        </p>
      )}

      <div className="flex gap-2">
        <Button
          variant="primary"
          type="submit"
          loading={busy === "save"}
          disabled={busy !== null || chosen.size === 0}
        >
          {conn ? "Save" : "Connect"}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
