"use client";

import { Check, ChevronDown, Play, Search } from "lucide-react";
import { type CSSProperties, useEffect, useId, useRef, useState } from "react";
import { Stop } from "@/components/ui/Stop";

// Kokoro names a voice by accent, sex and name: "bf_emma" is a British woman, Emma.
export const ACCENTS: Record<string, string> = { a: "American", b: "British" };

export const nameOf = (id: string) => id.slice(3).replace(/^\w/, (c) => c.toUpperCase());
const sexOf = (id: string) => (id[1] === "m" ? "male" : "female");
const describe = (id: string) => `${ACCENTS[id[0] ?? ""] ?? ""} English, ${sexOf(id)}`;

// Hue pairs that stay clear in both themes; muddy olives and browns are left out.
const PAIRS: [number, number][] = [
  [200, 262],
  [255, 310],
  [300, 352],
  [345, 25],
  [25, 350],
  [165, 225],
  [145, 200],
  [230, 295],
  [330, 280],
  [55, 15],
  [185, 250],
  [280, 215],
];

/** A hue pair from the voice's name, so each voice keeps its own colours everywhere. */
function huesOf(id: string): [number, number] {
  let h = 7;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PAIRS[h % PAIRS.length] ?? [255, 310];
}

export function VoiceOrb({
  id,
  size = 28,
  playing = false,
}: {
  id: string;
  size?: number;
  playing?: boolean;
}) {
  const [a, b] = huesOf(id);
  const style = {
    width: size,
    height: size,
    color: `oklch(0.72 0.15 ${a})`,
    background: `radial-gradient(120% 120% at 28% 18%, oklch(0.95 0.05 ${a}) 0%, oklch(0.78 0.15 ${a}) 30%, oklch(0.6 0.19 ${b}) 70%, oklch(0.42 0.15 ${b}) 100%)`,
  } as CSSProperties;
  return (
    <span className="voice-orb" data-playing={playing || undefined} style={style} aria-hidden>
      {playing && (
        <span className="voice-bars">
          {[0, -0.3, -0.55].map((delay) => (
            <span key={delay} className="voice-bar" style={{ animationDelay: `${delay}s` }} />
          ))}
        </span>
      )}
    </span>
  );
}

const matches = (id: string, query: string) => {
  const words = `${nameOf(id)} ${describe(id)}`.toLowerCase().split(/[\s,]+/);
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((q) => words.some((w) => w.startsWith(q)));
};

/** Picks a reading voice from a gallery where each voice can be heard before it is chosen. */
export function VoicePicker({
  voices,
  value,
  playing,
  disabled,
  onChange,
  onHear,
  onStop,
}: {
  voices: string[];
  value: string;
  /** The voice whose sample is playing, if any. */
  playing: string | null;
  disabled?: boolean;
  onChange: (id: string) => void;
  onHear: (id: string) => void;
  onStop: () => void;
}) {
  const uid = useId().replace(/[^\w]/g, "");
  const anchor = { "--anchor": `--voice-${uid}` } as CSSProperties;
  const pop = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [accent, setAccent] = useState<string | null>(null);

  useEffect(() => {
    const el = pop.current;
    if (!el) return;
    const onToggle = (e: Event) => setOpen((e as ToggleEvent).newState === "open");
    el.addEventListener("toggle", onToggle);
    return () => el.removeEventListener("toggle", onToggle);
  }, []);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    requestAnimationFrame(() => {
      pop.current?.querySelector("input:checked")?.scrollIntoView({ block: "center" });
      search.current?.focus();
    });
  }, [open]);

  const choose = (id: string) => {
    onChange(id);
    onHear(id);
  };

  const shown = voices.filter((v) => (!accent || v[0] === accent) && matches(v, query));
  const groups = Object.entries(ACCENTS)
    .filter(([key]) => !accent || key === accent)
    .map(([key, label]) => [label, shown.filter((v) => v.startsWith(key))] as const)
    .filter(([, list]) => list.length > 0);

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        popoverTarget={`voices-${uid}`}
        disabled={disabled}
        aria-label={value ? `Voice: ${nameOf(value)}, ${describe(value)}` : "Voice"}
        style={anchor}
        className="tooltip-anchor group flex h-12 w-72 items-center gap-3 -ml-2 rounded-lg pr-3 pl-2 text-left transition-colors hover:bg-hover disabled:opacity-50 aria-expanded:bg-hover"
      >
        {value ? (
          <VoiceOrb id={value} size={32} playing={playing === value} />
        ) : (
          <span className="size-8 rounded-full bg-subtle" />
        )}
        <span className="min-w-0 flex-1">
          <span className="block text-ui font-medium text-ink">
            {value ? nameOf(value) : "Choose a voice"}
          </span>
          {value && <span className="block text-caption text-muted">{describe(value)}</span>}
        </span>
        <ChevronDown
          className={`size-4 shrink-0 text-icon transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
          strokeWidth={1.75}
          aria-hidden
        />
      </button>
      {value && (
        <button
          type="button"
          disabled={disabled}
          aria-label={playing === value ? "Stop the sample" : "Hear this voice"}
          title={playing === value ? "Stop the sample" : "Hear this voice"}
          onClick={() => (playing === value ? onStop() : onHear(value))}
          className="grid size-9 place-items-center rounded-full border border-edge bg-page text-ink transition-[background-color,transform] hover:bg-hover active:scale-95 disabled:opacity-50"
        >
          {playing === value ? (
            <Stop className="size-3.5" aria-hidden />
          ) : (
            <Play className="ml-0.5 size-4" fill="currentColor" aria-hidden />
          )}
        </button>
      )}

      <div
        ref={pop}
        id={`voices-${uid}`}
        popover="auto"
        role="dialog"
        aria-label="Choose a voice"
        data-align="start"
        style={anchor}
        className="anchored w-[min(28rem,92vw)] overflow-hidden rounded-lg border border-line-strong bg-surface"
      >
        <div className="grid gap-2 border-b border-line p-2">
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-icon"
              strokeWidth={1.75}
              aria-hidden
            />
            <input
              ref={search}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Find a voice"
              placeholder="Find a voice, like Emma or male"
              className="h-control w-full rounded-md bg-subtle pr-2 pl-8 text-ui text-ink outline-none placeholder:text-muted focus:ring-1 focus:ring-accent"
            />
          </div>
          <fieldset aria-label="Accent" className="flex gap-1">
            {[null, ...Object.keys(ACCENTS)].map((key) => (
              <button
                key={key ?? "all"}
                type="button"
                aria-pressed={accent === key}
                onClick={() => setAccent(key)}
                className="h-control-sm rounded-full px-3 text-caption text-muted transition-colors hover:bg-hover hover:text-ink aria-pressed:bg-active aria-pressed:text-ink"
              >
                {key ? ACCENTS[key] : "All accents"}
              </button>
            ))}
          </fieldset>
        </div>
        <fieldset className="max-h-[min(26rem,60vh)] overflow-y-auto px-2 pb-2">
          <legend className="sr-only">Voice</legend>
          {groups.map(([label, list]) => (
            <div key={label} className="mb-2 last:mb-0">
              <p className="eyebrow sticky top-0 z-1 -mx-2 bg-surface/95 px-3 pt-2.5 pb-1.5 backdrop-blur">
                {label} English
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {list.map((v) => {
                  const on = v === value;
                  const sounding = playing === v;
                  return (
                    <div key={v} className="group/voice relative">
                      <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-transparent p-2 pr-10 transition-colors hover:bg-hover has-checked:border-accent/60 has-checked:bg-selected has-focus-visible:border-accent">
                        <input
                          type="radio"
                          name={`voice-${uid}`}
                          value={v}
                          checked={on}
                          aria-label={`${nameOf(v)}, ${sexOf(v)}`}
                          onChange={() => choose(v)}
                          onClick={(e) => e.detail > 0 && pop.current?.hidePopover()}
                          onKeyDown={(e) => e.key === "Enter" && pop.current?.hidePopover()}
                          className="sr-only"
                        />
                        <VoiceOrb id={v} size={30} playing={sounding} />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1 text-ui text-ink">
                            <span className="fade-end">{nameOf(v)}</span>
                            {on && (
                              <Check
                                className="size-3.5 shrink-0 text-accent"
                                strokeWidth={2.5}
                                aria-hidden
                              />
                            )}
                          </span>
                          <span className="block text-caption text-muted">{sexOf(v)}</span>
                        </span>
                      </label>
                      <button
                        type="button"
                        aria-label={sounding ? `Stop ${nameOf(v)}` : `Hear ${nameOf(v)}`}
                        onClick={() => (sounding ? onStop() : onHear(v))}
                        className={`absolute top-1/2 right-2 grid size-7 -translate-y-1/2 place-items-center rounded-full bg-page text-ink shadow-[0_1px_3px_rgb(0_0_0/0.25)] transition-[opacity,transform] hover:scale-105 focus-visible:opacity-100 active:scale-95 ${sounding ? "opacity-100" : "opacity-0 group-hover/voice:opacity-100"}`}
                      >
                        {sounding ? (
                          <Stop className="size-3" aria-hidden />
                        ) : (
                          <Play className="ml-px size-3" fill="currentColor" aria-hidden />
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
          {groups.length === 0 && (
            <p className="px-2 py-6 text-center text-ui text-muted">No voice matches that.</p>
          )}
        </fieldset>
      </div>
    </div>
  );
}
