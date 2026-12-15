"use client";

import { Check, Dices } from "lucide-react";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import {
  type Accent,
  type Corners,
  type Look as LookChoice,
  type Motion,
  PRESETS,
  previewAttrs,
  surprise,
  type Tint,
  type Typeface,
  useLook,
} from "@/stores/look";
import { Row } from "./parts";

const CORNERS: { value: Corners; label: string }[] = [
  { value: "sharp", label: "Sharp" },
  { value: "soft", label: "Soft" },
  { value: "round", label: "Round" },
];

const FONTS: { value: Typeface; label: string }[] = [
  { value: "inter", label: "Inter" },
  { value: "serif", label: "Source Serif" },
  { value: "mono", label: "Plex Mono" },
  { value: "system", label: "System" },
];

const ACCENTS: { value: Accent; label: string }[] = [
  { value: "cobalt", label: "Cobalt" },
  { value: "teal", label: "Teal" },
  { value: "rose", label: "Rose" },
  { value: "amber", label: "Amber" },
  { value: "violet", label: "Violet" },
  { value: "graphite", label: "Graphite" },
];

const TINTS: { value: Tint; label: string }[] = [
  { value: "neutral", label: "Neutral" },
  { value: "paper", label: "Warm paper" },
  { value: "slate", label: "Cool slate" },
];

const MOTIONS: { value: Motion; label: string }[] = [
  { value: "full", label: "Full" },
  { value: "calm", label: "Calm" },
];

const same = (a: LookChoice, b: LookChoice) => JSON.stringify(a) === JSON.stringify(b);

/** A tiny paper page drawn in a look's own corners, type, tint and accent. */
function Miniature({ look }: { look: LookChoice }) {
  return (
    <div
      data-look
      {...previewAttrs({ ...look, motion: "full" })}
      aria-hidden
      className="flex h-24 flex-col gap-1.5 overflow-hidden rounded-md border border-line bg-page p-2 font-sans"
    >
      <div className="flex items-center gap-1">
        <span className="h-1.5 w-8 rounded-xs bg-hover" />
        <span className="ml-auto h-1.5 w-4 rounded-xs bg-accent" />
      </div>
      <div className="flex flex-1 items-center gap-2 rounded-sm border border-line bg-surface px-2">
        <span className="rounded-sm bg-accent px-1.5 py-0.5 text-caption leading-tight text-on-accent">
          Aa
        </span>
        <span className="grid flex-1 gap-1">
          <span className="h-px w-full bg-accent" />
          <span className="h-px w-2/3 bg-line-strong" />
          <span className="h-px w-4/5 bg-line-strong" />
        </span>
      </div>
      <p className="fade-end text-caption leading-tight text-body">The paper, mapped.</p>
    </div>
  );
}

/** Corners, typeface, accent, paper tint and motion, with presets and a dice roll. */
export function Look() {
  const look = useLook((s) => s.look);
  const set = useLook.getState().set;
  return (
    <>
      <fieldset className="grid gap-2 py-3">
        <div className="flex items-center justify-between gap-3">
          <legend className="text-ui text-muted">Looks</legend>
          <button
            type="button"
            onClick={() => set(surprise(look))}
            className="flex h-control-sm items-center gap-1.5 rounded-sm px-2 text-caption text-body hover:bg-hover hover:text-ink"
          >
            <Dices className="size-4 text-icon" /> Surprise me
          </button>
        </div>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-2.5">
          {PRESETS.map((p) => {
            const chosen = same(p.look, look);
            return (
              <label
                key={p.name}
                className="group relative grid cursor-pointer content-start gap-1.5 rounded-lg p-1.5 outline-accent hover:bg-hover has-checked:bg-selected has-focus-visible:outline-2"
              >
                <input
                  type="radio"
                  name="look-preset"
                  className="sr-only"
                  checked={chosen}
                  onChange={() => set(p.look)}
                />
                <Miniature look={p.look} />
                <span className="flex items-center gap-1 px-0.5 text-ui text-ink">
                  {p.name}
                  {chosen && <Check className="size-3.5 text-accent" aria-hidden />}
                </span>
                <span className="px-0.5 text-caption text-muted">{p.blurb}</span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <Row label="Corners">
        <SegmentedControl
          label="Corners"
          size="sm"
          options={CORNERS}
          value={look.corners}
          onChange={(corners) => set({ corners })}
        />
      </Row>

      <Row label="Typeface">
        <fieldset className="flex flex-wrap gap-1.5">
          <legend className="sr-only">Typeface</legend>
          {FONTS.map((f) => (
            <label
              key={f.value}
              data-look
              {...previewAttrs({ ...look, font: f.value })}
              className="flex h-control cursor-pointer items-center gap-2 rounded-sm border border-line bg-surface px-2.5 font-sans text-ui text-body hover:border-line-strong has-checked:border-accent has-checked:text-ink has-focus-visible:outline-2 has-focus-visible:outline-accent"
            >
              <input
                type="radio"
                name="look-font"
                className="sr-only"
                checked={look.font === f.value}
                onChange={() => set({ font: f.value })}
              />
              <span aria-hidden className="text-title leading-none">
                Aa
              </span>
              {f.label}
            </label>
          ))}
        </fieldset>
      </Row>

      <Row label="Accent">
        <fieldset className="flex flex-wrap gap-1">
          <legend className="sr-only">Accent</legend>
          {ACCENTS.map((a) => (
            <label
              key={a.value}
              data-look
              {...previewAttrs({ ...look, accent: a.value })}
              title={a.label}
              className="grid size-control cursor-pointer place-items-center rounded-full has-focus-visible:outline-2 has-focus-visible:outline-accent"
            >
              <input
                type="radio"
                name="look-accent"
                className="sr-only"
                aria-label={a.label}
                checked={look.accent === a.value}
                onChange={() => set({ accent: a.value })}
              />
              <span className="grid size-6 place-items-center rounded-full bg-accent ring-accent ring-offset-2 ring-offset-page [:checked+&]:ring-2">
                {look.accent === a.value && (
                  <Check className="size-3.5 text-on-accent" aria-hidden />
                )}
              </span>
            </label>
          ))}
        </fieldset>
      </Row>

      <Row label="Paper">
        <fieldset className="flex flex-wrap gap-1.5">
          <legend className="sr-only">Paper</legend>
          {TINTS.map((t) => (
            <label
              key={t.value}
              data-look
              {...previewAttrs({ ...look, tint: t.value })}
              className="flex h-control cursor-pointer items-center gap-2 rounded-sm border border-line bg-page px-2.5 text-ui text-body hover:border-line-strong has-checked:border-accent has-checked:text-ink has-focus-visible:outline-2 has-focus-visible:outline-accent"
            >
              <input
                type="radio"
                name="look-tint"
                className="sr-only"
                checked={look.tint === t.value}
                onChange={() => set({ tint: t.value })}
              />
              <span aria-hidden className="flex -space-x-1">
                <span className="size-3.5 rounded-full border border-line-strong bg-surface" />
                <span className="size-3.5 rounded-full border border-line-strong bg-hover" />
                <span className="size-3.5 rounded-full border border-line-strong bg-body" />
              </span>
              {t.label}
            </label>
          ))}
        </fieldset>
      </Row>

      <Row label="Motion">
        <SegmentedControl
          label="Motion"
          size="sm"
          options={MOTIONS}
          value={look.motion}
          onChange={(motion) => set({ motion })}
        />
      </Row>
    </>
  );
}
