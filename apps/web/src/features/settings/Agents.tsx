"use client";

import { Pencil, Plus, Trash2 } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { ProviderLogo } from "@/components/ProviderLogo";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { IconButton } from "@/components/ui/IconButton";
import { Spinner } from "@/components/ui/Loading";
import { api, explain } from "@/lib/api";
import type { AgentConnection, AgentPreset, AgentsOut } from "@/types/library";

/** Agent harnesses connected over the Agent Client Protocol, to answer questions with their own model. */
export function Agents({ onChange }: { onChange: () => void }) {
  const [data, setData] = useState<AgentsOut | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [editing, setEditing] = useState<AgentConnection | "new" | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  useEffect(() => {
    api.agents().then(setData, (e) => setProblem(explain(e)));
  }, []);

  const saved = (next: AgentsOut) => {
    setData(next);
    setEditing(null);
    onChange();
  };

  const remove = async (id: string) => {
    setProblem(null);
    try {
      await api.removeAgent(id);
      setData((d) => d && { ...d, agents: d.agents.filter((a) => a.id !== id) });
      setRemoving(null);
      onChange();
    } catch (e) {
      setProblem(explain(e));
    }
  };

  if (!data) return problem ? <p className="text-ui text-muted">{problem}</p> : <Spinner />;

  return (
    <div className="grid gap-3">
      {data.agents.length > 0 && (
        <ul className="divide-y divide-line border-y border-line" aria-label="Connected agents">
          {data.agents.map((a) => (
            <li key={a.id} className="flex min-h-row items-center gap-3 px-2 py-2 text-ui">
              <ProviderLogo id={a.preset} name={a.label} />
              <span className="grid min-w-0 flex-1 gap-0.5">
                <span className="text-ink">{a.label}</span>
                <span className="fade-end font-mono text-caption text-muted">{a.command}</span>
              </span>
              {removing === a.id ? (
                <span className="flex items-center gap-2">
                  <span className="text-caption text-muted">Remove it?</span>
                  <Button variant="danger" onClick={() => void remove(a.id)}>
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
                    label={`Change ${a.label}`}
                    onClick={() => setEditing(a)}
                  />
                  <IconButton
                    icon={Trash2}
                    label={`Remove ${a.label}`}
                    danger
                    onClick={() => setRemoving(a.id)}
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
        <ConnectAgent
          key={editing === "new" ? "new" : editing.id}
          presets={data.presets}
          agent={editing === "new" ? null : editing}
          onSaved={saved}
          onCancel={() => setEditing(null)}
        />
      ) : (
        <div>
          <Button icon={Plus} onClick={() => setEditing("new")}>
            Connect an agent
          </Button>
        </div>
      )}
      <p className="text-caption text-muted">
        Paprish starts the agent on this computer for each question, in an empty folder, and gives
        it the paper in the question itself. It turns down every request to edit files or run
        commands. The agent answers with its own model and account, so it may cost money there.
      </p>
    </div>
  );
}

function ConnectAgent({
  presets,
  agent,
  onSaved,
  onCancel,
}: {
  presets: AgentPreset[];
  agent: AgentConnection | null;
  onSaved: (next: AgentsOut) => void;
  onCancel: () => void;
}) {
  const [presetId, setPresetId] = useState(agent?.preset ?? presets[0]?.id ?? "custom");
  const preset = presets.find((p) => p.id === presetId);
  const custom = presetId === "custom";
  const [name, setName] = useState(agent?.label ?? "");
  const [command, setCommand] = useState(agent?.command ?? preset?.command ?? "");
  const [found, setFound] = useState<string | null>(null);
  const [busy, setBusy] = useState<"check" | "save" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const pick = (p: AgentPreset) => {
    setPresetId(p.id);
    setCommand(p.command);
    setFound(null);
    setProblem(null);
  };

  const check = async () => {
    setBusy("check");
    setProblem(null);
    setFound(null);
    try {
      const info = await api.checkAgent(command);
      setFound(`${info.name}${info.version ? ` ${info.version}` : ""} answered.`);
    } catch (e) {
      setProblem(explain(e));
    }
    setBusy(null);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy("save");
    setProblem(null);
    try {
      onSaved(
        await api.saveAgent(agent?.id ?? null, {
          preset: presetId,
          label: custom ? name : null,
          command,
        }),
      );
    } catch (err) {
      setProblem(explain(err));
      setBusy(null);
    }
  };

  return (
    <form
      onSubmit={save}
      aria-label={agent ? `Change ${agent.label}` : "Connect an agent"}
      className="grid gap-4 rounded-md border border-line p-4"
    >
      <fieldset className="grid gap-1.5" disabled={Boolean(agent)}>
        <legend className="mb-1.5 text-caption text-muted">Agent</legend>
        <div className="grid grid-cols-2 gap-x-4">
          {presets.map((p) => (
            <label
              key={p.id}
              className="flex min-h-control-sm cursor-pointer items-center gap-2 text-ui text-ink"
            >
              <input
                type="radio"
                name="agent"
                className="size-4 cursor-pointer"
                checked={presetId === p.id}
                onChange={() => pick(p)}
              />
              {p.label}
            </label>
          ))}
        </div>
      </fieldset>

      {custom && (
        <TextField
          label="Name"
          value={name}
          placeholder="My agent"
          onChange={(e) => setName(e.target.value)}
        />
      )}
      <TextField
        label="Command"
        value={command}
        spellCheck={false}
        autoComplete="off"
        placeholder="my-agent --acp"
        hint={
          preset?.install
            ? `Install it first if you have not: ${preset.install}. Then sign in to it once in a terminal.`
            : "The command that starts the agent in its ACP mode. Sign in to it once in a terminal first."
        }
        onChange={(e) => {
          setCommand(e.target.value);
          setFound(null);
        }}
      />

      <div className="flex items-center gap-3">
        <Button
          loading={busy === "check"}
          disabled={busy !== null || !command.trim()}
          onClick={() => void check()}
        >
          Check
        </Button>
        {found && (
          <span role="status" className="text-caption text-muted">
            {found}
          </span>
        )}
      </div>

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
          disabled={busy !== null || !command.trim() || (custom && !name.trim())}
        >
          {agent ? "Save" : "Connect"}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
