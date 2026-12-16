"use client";

import { Check, ChevronDown, RotateCw, Settings } from "lucide-react";
import { useRouter } from "next/navigation";
import { type CSSProperties, useCallback, useEffect, useId, useRef, useState } from "react";
import { ProviderLogo, withoutMaker } from "@/components/ProviderLogo";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Spinner } from "@/components/ui/Loading";
import { api, explain } from "@/lib/api";
import { useSearchKey } from "@/lib/searchKey";
import type { AgentModels, AppStatus, ModelChoice } from "@/types/library";

type Listed = AgentModels | { error: string } | "loading";

const provider = (ref: string) => ref.slice(0, ref.indexOf(":"));
const modelOf = (ref: string) => ref.slice(ref.indexOf(":") + 1);

const showChosen = (box: HTMLElement | null) => {
  const row = box?.querySelector<HTMLElement>("[aria-current]");
  if (!box || !row) return;
  box.scrollTop = row.offsetTop - (box.clientHeight - row.offsetHeight) / 2;
  box.scrollIntoView({ block: "nearest" });
};

/** Every model that can answer: the map model, local and connected ones, and each agent's own. */
export function ModelPicker() {
  const raw = useId();
  const id = `models-${raw.replace(/[^a-zA-Z0-9]/g, "")}`;
  const anchor = { "--anchor": `--${id}` } as CSSProperties;
  const router = useRouter();
  const pop = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  useSearchKey(list, () => search.current?.select());
  const [status, setStatus] = useState<AppStatus | null>(null);
  const [agents, setAgents] = useState<Record<string, Listed>>({});
  const [query, setQuery] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  // Groups the reader folded or opened; the rest follow `foldedAtFirst`.
  const [folds, setFolds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    api.status().then(setStatus, () => {});
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: each search starts from its first result
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [query]);

  const listAgent = useCallback((aid: string, fresh = false) => {
    setAgents((a) => ({ ...a, [aid]: "loading" }));
    api.agentModels(aid, fresh).then(
      (m) => setAgents((a) => ({ ...a, [aid]: m })),
      (e) => setAgents((a) => ({ ...a, [aid]: { error: explain(e) } })),
    );
  }, []);

  const opened = () => {
    search.current?.focus();
    for (const box of list.current?.querySelectorAll<HTMLElement>("[data-models]") ?? [])
      showChosen(box);
    api.status().then(
      (s) => {
        setStatus(s);
        for (const c of s.choices)
          if (c.agent && !agents[provider(c.ref)]) listAgent(provider(c.ref));
      },
      () => {},
    );
  };

  const pick = async (ref: string | null) => {
    setProblem(null);
    try {
      setStatus(await api.setChatModel(ref));
      pop.current?.hidePopover();
    } catch (e) {
      setProblem(explain(e));
    }
  };

  const current = status?.chat_model ?? null;
  // With no choice of its own, the chat answers with the map model, so that row is ticked.
  const answering = current ?? status?.model ?? null;
  const agentLabel = (aid: string) =>
    status?.choices.find((c) => c.agent && provider(c.ref) === aid)?.name ?? aid;
  const agentModelName = (aid: string, value: string | null | undefined) => {
    const listed = agents[aid];
    const found =
      listed && typeof listed === "object" && "options" in listed
        ? listed.options.find((o) => o.value === value)
        : undefined;
    if (found) return withoutMaker(found.name);
    return value ? value.slice(value.indexOf("/") + 1) : null;
  };
  const nameOf = (ref: string | null): string => {
    if (!status || ref === null) return "Model";
    const choice = status.choices.find((c) => c.ref === ref);
    if (choice) return choice.name;
    const aid = provider(ref);
    const agent = status.choices.find((c) => c.agent && provider(c.ref) === aid);
    return agent ? `${agent.name} · ${agentModelName(aid, modelOf(ref))}` : modelOf(ref);
  };

  const isAgent = (ref: string) =>
    Boolean(status?.choices.some((c) => c.agent && provider(c.ref) === provider(ref)));
  /** An agent's model shows its maker's logo when its value names one ("maker/model"), else the agent's. */
  const logoOf = (ref: string | null): string => {
    if (ref === null) return "";
    if (!isAgent(ref)) return ref;
    const own = agents[provider(ref)];
    const model =
      modelOf(ref) === "agent"
        ? own && typeof own === "object" && "current" in own
          ? own.current
          : null
        : modelOf(ref);
    return model?.includes("/") ? model : provider(ref);
  };
  /** What the button shows beside the logo: the model alone, as the logo already names its maker. */
  const shownOf = (ref: string | null): string => {
    if (!status || ref === null || !isAgent(ref)) return withoutMaker(nameOf(ref));
    const aid = provider(ref);
    const own = agents[aid];
    const value =
      modelOf(ref) === "agent"
        ? own && typeof own === "object" && "current" in own
          ? own.current
          : null
        : modelOf(ref);
    return agentModelName(aid, value) ?? agentLabel(aid);
  };

  const q = query.trim().toLowerCase();
  /** An agent's long list starts folded unless the current choice is in it; a search opens everything. */
  const foldedAtFirst = (key: string, agent: boolean) => agent && provider(answering ?? "") !== key;
  const fold = (key: string, agent: boolean) => ({
    folded: !q && (folds[key] ?? foldedAtFirst(key, agent)),
    onFold: () => setFolds((f) => ({ ...f, [key]: !(f[key] ?? foldedAtFirst(key, agent)) })),
  });
  const hit = (...texts: (string | null | undefined)[]) =>
    !q || texts.some((t) => t?.toLowerCase().includes(q));

  const groups = new Map<string, ModelChoice[]>();
  for (const c of status?.choices ?? []) {
    if (c.agent || !hit(c.name, c.provider)) continue;
    groups.set(c.provider, [...(groups.get(c.provider) ?? []), c]);
  }
  const agentChoices = (status?.choices ?? []).filter((c) => c.agent);

  return (
    <>
      <button
        type="button"
        popoverTarget={id}
        aria-haspopup="dialog"
        aria-label={`Chat model: ${nameOf(answering)}`}
        className="tooltip-anchor flex h-control-sm max-w-full min-w-0 items-center gap-1 rounded-sm px-1.5 text-caption text-muted hover:bg-hover hover:text-ink"
        style={anchor}
      >
        {status && <ProviderLogo id={logoOf(answering)} name={nameOf(answering)} />}
        <span className="fade-end">{shownOf(answering)}</span>
        <ChevronDown className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
      </button>
      <div
        ref={pop}
        id={id}
        popover="auto"
        role="dialog"
        aria-label="Chat model"
        data-align="start"
        style={anchor}
        className="anchored w-80 overflow-hidden rounded-md border border-line-strong bg-surface shadow-overlay"
        onToggle={(e) => {
          if ((e.nativeEvent as ToggleEvent).newState === "open") opened();
          else {
            setQuery("");
            setProblem(null);
          }
        }}
      >
        {/* Layout lives inside: a display class on the popover itself would keep it shown when closed. */}
        <div ref={list} className="flex max-h-[min(28rem,70vh)] flex-col">
          <input
            ref={search}
            type="search"
            value={query}
            aria-label="Find a model"
            placeholder="Find a model"
            className="h-control shrink-0 border-b border-line bg-transparent px-3 text-ui text-ink outline-none placeholder:text-muted"
            onChange={(e) => setQuery(e.target.value)}
          />
          {problem && (
            <p role="alert" className="shrink-0 px-3 py-2 text-caption text-ink">
              {problem}
            </p>
          )}
          <div ref={scroller} className="fade-edges-y overflow-y-auto overscroll-contain p-1">
            {!status ? (
              <Spinner className="m-3" />
            ) : (
              <>
                {[...groups].map(([name, list]) => (
                  <Group
                    key={name}
                    title={name === "local" ? "Local" : name}
                    count={list.length}
                    {...fold(name, false)}
                  >
                    {list.map((c) => (
                      <Row
                        key={c.ref}
                        logo={c.ref}
                        label={c.name}
                        on={c.ref === answering}
                        onPick={() => void pick(c.ref)}
                      />
                    ))}
                  </Group>
                ))}
                {agentChoices.map((c) => {
                  const aid = provider(c.ref);
                  const listed = agents[aid];
                  const models =
                    listed && typeof listed === "object" && "options" in listed ? listed : null;
                  // An agent's "default" is a pointer to one of its models, so only the models are listed.
                  const shown =
                    models?.options.filter((o) => !isDefault(o) && hit(o.name, o.value, c.name)) ??
                    [];
                  if (q && !hit(c.name) && shown.length === 0) return null;
                  return (
                    <Group
                      key={c.ref}
                      title={agentLabel(aid)}
                      logo={aid}
                      count={models ? (q ? shown.length : models.options.length) : undefined}
                      {...fold(aid, true)}
                      action={
                        <IconButton
                          icon={RotateCw}
                          size="sm"
                          label={`List ${c.name}'s models again`}
                          disabled={listed === "loading"}
                          onClick={() => listAgent(aid, true)}
                        />
                      }
                    >
                      {listed === "loading" && (
                        <p className="flex items-center gap-2 px-3 py-1.5 text-caption text-muted">
                          <Spinner /> Asking {c.name} for its models
                        </p>
                      )}
                      {listed && typeof listed === "object" && "error" in listed && (
                        <p className="px-3 py-1.5 text-caption text-muted">{listed.error}</p>
                      )}
                      {shown.map((o) => {
                        const ref = `${aid}:${o.value}`;
                        return (
                          <Row
                            key={ref}
                            logo={o.value}
                            label={withoutMaker(o.name)}
                            on={
                              answering === ref ||
                              (answering === c.ref && models?.current === o.value)
                            }
                            onPick={() => void pick(ref)}
                          />
                        );
                      })}
                    </Group>
                  );
                })}
              </>
            )}
          </div>
          <div className="shrink-0 border-t border-line p-1.5">
            <Button
              variant="ghost"
              icon={Settings}
              className="w-full justify-start"
              onClick={() => {
                pop.current?.hidePopover();
                router.push("/settings#models");
              }}
            >
              Model settings
            </Button>
          </div>
        </div>
      </div>
    </>
  );
}

const isDefault = (o: { name: string; value: string }) =>
  o.value === "default" || /\bdefault\b/i.test(o.name);

function Group({
  title,
  logo,
  count,
  folded,
  onFold,
  action,
  children,
}: {
  title: string;
  logo?: string;
  count?: number;
  folded: boolean;
  onFold: () => void;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="mt-1 border-t border-line pt-1 first:mt-0 first:border-t-0 first:pt-0"
    >
      <div className="flex min-h-control-sm items-center pr-1">
        <button
          type="button"
          aria-expanded={!folded}
          className="flex min-h-control-sm min-w-0 flex-1 items-center gap-2 rounded-sm pr-2 pl-1.5 text-left hover:bg-hover"
          onClick={(e) => {
            const group = e.currentTarget.closest("section");
            onFold();
            requestAnimationFrame(() => group?.scrollIntoView({ block: "nearest" }));
          }}
        >
          {logo && <ProviderLogo id={logo} name={title} />}
          <span className="eyebrow min-w-0 flex-1 fade-end">{title}</span>
          {count !== undefined && <span className="text-caption text-muted">{count}</span>}
          <ChevronDown
            className={`size-4 shrink-0 text-icon transition-transform ${folded ? "" : "rotate-180"}`}
            strokeWidth={1.75}
            aria-hidden
          />
        </button>
        {action}
      </div>
      {!folded && (
        <div
          key={count}
          ref={showChosen}
          data-models
          className="fade-edges-y relative max-h-56 overflow-x-hidden overflow-y-auto"
        >
          {children}
        </div>
      )}
    </section>
  );
}

function Row({
  logo,
  label,
  note,
  on,
  onPick,
}: {
  logo: string;
  label: string;
  note?: string | null;
  on: boolean;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      aria-current={on || undefined}
      className="flex min-h-control w-full items-center gap-2 rounded-sm px-2 py-1 text-left text-ui text-ink -outline-offset-2 hover:bg-hover"
      onClick={onPick}
    >
      <ProviderLogo id={logo} name={label} />
      <span className="grid min-w-0 flex-1">
        <span className="fade-end">{label}</span>
        {note && <span className="fade-end text-caption text-muted">{note}</span>}
      </span>
      {on && <Check className="size-4 shrink-0 text-accent" strokeWidth={2} aria-hidden />}
    </button>
  );
}
