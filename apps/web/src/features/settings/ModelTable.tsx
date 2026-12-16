"use client";

import { ChevronDown } from "lucide-react";
import { type ReactNode, useState } from "react";
import { ProviderLogo, withoutMaker } from "@/components/ProviderLogo";
import { SearchField } from "@/components/ui/Field";
import { Spinner } from "@/components/ui/Loading";
import { api, explain } from "@/lib/api";
import type { AgentModels, AppStatus, ModelChoice } from "@/types/library";
import { tokens } from "./format";

type Listed = AgentModels | { error: string } | "loading";
type Use = "maps" | "chat";

const USES: [Use, string][] = [
  ["maps", "Maps"],
  ["chat", "Chat"],
];

const NESTED = <span className="w-12 shrink-0" />;

const showChosen = (box: HTMLDivElement | null) => {
  const row = box?.querySelector("input:checked")?.closest("tr");
  if (box && row) box.scrollTop = row.offsetTop - box.clientHeight / 2;
};

const ownerOf = (ref: string) => ref.slice(0, ref.indexOf(":"));
const modelOf = (ref: string) => ref.slice(ref.indexOf(":") + 1);

const noteFor = (c: ModelChoice) =>
  [
    c.local ? "Local, free" : `${c.provider}, paid`,
    c.context_window ? `${tokens(c.context_window)} context` : null,
  ]
    .filter(Boolean)
    .join(" · ");

/** Every model as a row, ticked under what it is used for; an agent's own models unfold below it. */
export function ModelTable({
  status,
  maps,
  chat,
  onPick,
}: {
  status: AppStatus;
  maps: string;
  chat: string;
  onPick: (use: Use, ref: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [lists, setLists] = useState<Record<string, Listed>>({});

  const models = status.choices.filter((c) => !c.agent);
  const agents = status.choices.filter((c) => c.agent);
  const chosen = [...new Set([maps, chat])];
  const missing = chosen.filter(
    (ref) =>
      !models.some((c) => c.ref === ref) && !agents.some((a) => ownerOf(a.ref) === ownerOf(ref)),
  );

  const load = (aid: string) => {
    const had = lists[aid];
    if (had === "loading" || (had && "options" in had)) return;
    setLists((l) => ({ ...l, [aid]: "loading" }));
    api.agentModels(aid).then(
      (m) => setLists((l) => ({ ...l, [aid]: m })),
      (e) => setLists((l) => ({ ...l, [aid]: { error: explain(e) } })),
    );
  };

  const q = query.trim().toLowerCase();
  const hit = (...texts: string[]) => !q || texts.some((t) => t.toLowerCase().includes(q));

  const row = (ref: string, name: string, logo: string, note?: string, lead?: ReactNode) => (
    <tr key={ref} className="group hover:bg-hover">
      <th scope="row" className="rounded-l-sm p-0 text-left font-normal">
        <span className="flex min-h-row items-center gap-3 pr-3 pl-2 text-ink">
          {lead ?? <span className="w-5 shrink-0" />}
          <ProviderLogo id={logo} name={name} />
          <span className="min-w-0 flex-1 break-words">{name}</span>
          {note && (
            <span className="hidden text-right text-caption text-muted sm:inline">{note}</span>
          )}
        </span>
      </th>
      {USES.map(([use, label]) => (
        <td key={use} className="w-16 p-0 last:rounded-r-sm">
          <label className="grid min-h-row cursor-pointer place-items-center">
            <input
              type="radio"
              name={`model-${use}`}
              aria-label={`${label}: ${name}`}
              className="tick size-4 cursor-pointer"
              checked={ref === (use === "maps" ? maps : chat)}
              onChange={() => onPick(use, ref)}
            />
          </label>
        </td>
      ))}
    </tr>
  );

  const agentRows = (a: ModelChoice) => {
    const aid = ownerOf(a.ref);
    const list = lists[aid];
    const found = list && typeof list === "object" && "options" in list ? list : null;
    // An agent's "default" is a pointer to one of its models, which its own row already stands for.
    const options = (found?.options ?? []).filter(
      (o) => o.value !== "default" && !/\bdefault\b/i.test(o.name),
    );
    const unfolded = Boolean(q) || Boolean(open[aid]);
    const picked = chosen.filter((ref) => ownerOf(ref) === aid && ref !== a.ref);
    const shown = unfolded
      ? options.filter((o) => hit(o.name, o.value, a.name))
      : options.filter((o) => picked.includes(`${aid}:${o.value}`));
    const unlisted = picked.filter(
      (ref) => !options.some((o) => `${aid}:${o.value}` === ref) && hit(modelOf(ref), a.name),
    );
    const rows = [
      ...unlisted.map((ref) => {
        const model = modelOf(ref);
        const name = model.slice(model.indexOf("/") + 1);
        return row(ref, name, model.includes("/") ? model : aid, undefined, NESTED);
      }),
      ...shown.map((o) =>
        row(
          `${aid}:${o.value}`,
          withoutMaker(o.name),
          o.value.includes("/") ? o.value : aid,
          undefined,
          NESTED,
        ),
      ),
    ];
    return [
      (hit(a.name) || shown.length > 0) &&
        row(
          a.ref,
          a.name,
          aid,
          "Agent, its own default model",
          <button
            type="button"
            aria-expanded={unfolded}
            aria-label={`${a.name}'s models`}
            disabled={Boolean(q)}
            className="grid size-5 shrink-0 place-items-center rounded-sm text-icon hover:bg-pressed disabled:opacity-50"
            onClick={() => {
              if (!open[aid]) load(aid);
              setOpen((o) => ({ ...o, [aid]: !o[aid] }));
            }}
          >
            <ChevronDown
              className={`size-4 transition-transform ${unfolded ? "" : "-rotate-90"}`}
              strokeWidth={1.75}
              aria-hidden
            />
          </button>,
        ),
      unfolded && list && !found && (
        <tr key={`${aid}-state`}>
          <td colSpan={3} className="py-2 pl-17 text-caption text-muted">
            {list === "loading" ? (
              <span className="flex items-center gap-2">
                <Spinner /> Asking {a.name} for its models
              </span>
            ) : (
              "error" in list && list.error
            )}
          </td>
        </tr>
      ),
      rows.length > 0 && (
        <tr key={`${aid}-models`}>
          <td colSpan={3} className="p-0">
            <div className="@container">
              <div
                key={`${unfolded}-${Boolean(found)}`}
                ref={showChosen}
                className="fade-edges-y max-h-72 overflow-x-hidden overflow-y-auto overscroll-contain"
              >
                {/* As wide as the outer table whatever the scrollbar takes, so the ticks stay in their columns. */}
                <table
                  aria-label={`${a.name}'s models`}
                  className="w-[100cqw] table-fixed border-separate border-spacing-y-0.5"
                >
                  <tbody>{rows}</tbody>
                </table>
              </div>
            </div>
          </td>
        </tr>
      ),
    ];
  };

  return (
    <div data-search-scope>
      {(agents.length > 0 || models.length > 12) && (
        <SearchField
          label="Find a model"
          plain
          className="mb-3"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            if (e.target.value.trim()) for (const a of agents) load(ownerOf(a.ref));
          }}
        />
      )}
      <table
        aria-label="Models"
        className="w-full table-fixed border-separate border-spacing-y-0.5 text-ui"
      >
        <thead>
          <tr>
            <th scope="col" className="eyebrow px-2 pb-1 text-left">
              Model
            </th>
            {USES.map(([use, label]) => (
              <th key={use} scope="col" className="eyebrow w-16 pb-1 text-center">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {missing.map((ref) => hit(ref) && row(ref, ref, ref, "Not answering"))}
          {models.map((c) => hit(c.name, c.provider) && row(c.ref, c.name, c.ref, noteFor(c)))}
          {agents.map(agentRows)}
        </tbody>
      </table>
    </div>
  );
}
