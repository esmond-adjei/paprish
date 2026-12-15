"use client";

import { ArrowUp, AudioLines, Check, Mic, MicOff, X } from "lucide-react";
import { type PointerEvent, type RefObject, useEffect, useRef, useState } from "react";
import { useVoiceInput } from "@/components/Dictate";
import { IconButton } from "@/components/ui/IconButton";
import { Stop } from "@/components/ui/Stop";
import { loudness, Waveform } from "@/components/Waveform";
import { useVoice } from "@/stores/voice";

const STEP = 24;
const MAX = 0.6;

/** One line with its send button; grows with the text up to a cap, then scrolls, and can be dragged taller. */
export function Composer({
  value,
  placeholder,
  busy,
  canStop = true,
  inputRef,
  onChange,
  onSend,
  onStop,
  onDictate,
  talk = false,
}: {
  value: string;
  placeholder: string;
  busy: boolean;
  canStop?: boolean;
  inputRef?: RefObject<HTMLTextAreaElement | null>;
  onChange: (text: string) => void;
  onSend: () => void;
  onStop: () => void;
  /** Called when the person starts speaking the question instead of typing it. */
  onDictate?: () => void;
  /** Offer a hands-free conversation that sends each spoken question by itself. */
  talk?: boolean;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  // The least height the reader dragged to; the box still grows with the text past it.
  const [height, setHeight] = useState<number | null>(null);
  const drag = useRef<{ y: number; from: number } | null>(null);
  // The box's own least height, read before a drag raises its min-height.
  const floor = useRef<number | null>(null);
  const voice = useVoiceInput({
    value,
    onChange,
    busy,
    // After a render that may have just put the box back.
    focus: () => requestAnimationFrame(() => box.current?.focus()),
    onStart: onDictate,
    onSend: talk ? onSend : undefined,
  });

  if (voice.talking) return <Live value={value} busy={busy} voice={voice} />;

  const limit = (h: number) => {
    if (floor.current === null && height === null && box.current)
      floor.current = Number.parseFloat(getComputedStyle(box.current).minHeight);
    return Math.round(Math.min(Math.max(h, floor.current ?? 0), window.innerHeight * MAX));
  };
  const start = (e: PointerEvent<HTMLDivElement>) => {
    if (!box.current) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    limit(0);
    drag.current = { y: e.clientY, from: box.current.offsetHeight };
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current) setHeight(limit(drag.current.from + drag.current.y - e.clientY));
  };
  const now = () => height ?? box.current?.offsetHeight ?? 0;
  const dictating = voice.status !== "idle";
  const typed = value.trim() !== "";

  return (
    <div
      className={`relative flex rounded-md border border-edge bg-surface focus-within:border-accent ${dictating ? "flex-col" : "items-end"}`}
    >
      {/* biome-ignore lint/a11y/useSemanticElements: a focusable separator is the ARIA pattern for a resize handle */}
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize the question box"
        aria-valuenow={Math.round(now())}
        tabIndex={0}
        title="Drag to resize, double-click to reset"
        className="group/grip absolute inset-x-3 -top-1.5 z-1 flex h-3 cursor-ns-resize touch-none items-center justify-center outline-none"
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={() => {
          drag.current = null;
        }}
        onDoubleClick={() => setHeight(null)}
        onKeyDown={(e) => {
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            setHeight(limit(now() + (e.key === "ArrowUp" ? STEP : -STEP)));
          } else if (e.key === "Escape" || e.key === "Enter") {
            setHeight(null);
          }
        }}
      >
        {/* Shown only while the edge is pointed at or focused, so the box keeps a clean border. */}
        <span className="h-1 w-8 rounded-full bg-accent opacity-0 transition-opacity group-hover/grip:opacity-100 group-focus-visible/grip:opacity-100 group-active/grip:opacity-100" />
      </div>
      <textarea
        ref={(el) => {
          box.current = el;
          if (inputRef) inputRef.current = el;
        }}
        value={value}
        rows={1}
        aria-label="Your question"
        placeholder={dictating ? "Listening…" : placeholder}
        style={
          height === null ? undefined : { minHeight: height, maxHeight: `max(${height}px, 40vh)` }
        }
        className={`field-sizing-content max-h-[40vh] min-h-[calc(var(--control)+12px)] flex-1 resize-none bg-transparent px-3 py-2.5 text-reading text-ink outline-none placeholder:text-muted ${dictating ? "placeholder:italic" : ""}`}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            onSend();
          }
        }}
      />
      {/* Keyed apart: a button reused across the swap would take the click's default, and submit. */}
      {dictating ? (
        <div key="dictating" className="flex items-center gap-1 pr-1.5 pb-1.5 pl-1.5">
          <IconButton icon={X} label="Throw away what was said" onClick={voice.discard} />
          <Waveform analyser={voice.analyser} className="mx-1 h-6 min-w-0 flex-1 text-muted" />
          <IconButton
            icon={Check}
            label="Stop dictating"
            disabled={voice.status === "finishing"}
            onClick={voice.dictate}
          />
          <IconButton
            icon={ArrowUp}
            label="Send now"
            disabled={voice.status === "finishing" || busy}
            className="bg-accent! text-on-accent! hover:bg-accent-hover!"
            onClick={async () => {
              await voice.finish();
              // After the box has taken the last words.
              window.setTimeout(onSend, 50);
            }}
          />
        </div>
      ) : (
        <div key="typing" className="m-1.5 flex shrink-0 items-center gap-0.5">
          {voice.ready && <IconButton icon={Mic} label="Dictate" onClick={voice.dictate} />}
          {/* Sending and talking share one place: the arrow comes once there is something to send. */}
          {busy ? (
            <IconButton
              key="stop"
              icon={Stop}
              label="Stop the answer"
              disabled={!canStop}
              onClick={onStop}
            />
          ) : typed || !(talk && voice.voiceReady && voice.ready) ? (
            typed && (
              <IconButton
                key="ask"
                icon={ArrowUp}
                type="submit"
                label="Ask"
                shortcut="Enter"
                className="bg-accent! text-on-accent! hover:bg-accent-hover!"
              />
            )
          ) : (
            <IconButton
              key="talk"
              icon={AudioLines}
              label="Talk hands-free"
              className="bg-active! text-ink! hover:bg-pressed!"
              onClick={voice.startTalk}
            />
          )}
        </div>
      )}
    </div>
  );
}

type Voice = ReturnType<typeof useVoiceInput>;

/** A hands-free conversation: what is happening now, a mute and a way out, over a glow that follows the voice. */
function Live({ value, busy, voice }: { value: string; busy: boolean; voice: Voice }) {
  const speaking = useVoice((s) => s.reading !== null);
  const said = value.trim();
  const state =
    voice.status === "connecting"
      ? "Connecting…"
      : voice.muted
        ? "Muted"
        : voice.status === "listening" || voice.status === "finishing"
          ? said || "Listening…"
          : speaking
            ? "Speaking…"
            : busy
              ? "Thinking…"
              : "Listening…";
  return (
    <div>
      <Glow analyser={voice.status === "listening" ? voice.analyser : null} />
      {/* biome-ignore lint/a11y/useSemanticElements: a labelled group of controls, not a form field set */}
      <div
        role="group"
        aria-label="Talking hands-free"
        className="relative flex min-h-[calc(var(--control)+14px)] items-center gap-1 rounded-md border border-edge bg-surface/85 py-1.5 pr-1.5 pl-3 backdrop-blur-sm"
      >
        <p
          aria-live="polite"
          className={`fade-lines-2 min-w-0 flex-1 text-reading ${said && voice.status !== "idle" ? "text-ink" : "text-muted"}`}
        >
          {state}
        </p>
        <IconButton
          icon={voice.muted ? MicOff : Mic}
          label={voice.muted ? "Unmute the microphone" : "Mute the microphone"}
          pressed={voice.muted}
          onClick={voice.toggleMute}
        />
        <button
          type="button"
          onClick={voice.endTalk}
          className="flex h-control items-center gap-2 rounded-sm bg-active px-3 text-ui font-medium text-ink hover:bg-pressed"
        >
          <span className="live-dots" aria-hidden>
            <span />
            <span />
            <span />
          </span>
          {voice.status === "connecting" ? "Cancel" : "End"}
        </button>
      </div>
    </div>
  );
}

/** A soft moving light behind the composer that swells as the person speaks. */
function Glow({ analyser }: { analyser: AnalyserNode | null }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!analyser) {
      el.style.setProperty("--level", "0");
      return;
    }
    const data = new Uint8Array(analyser.fftSize);
    let level = 0;
    let frame = 0;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      level += (loudness(analyser, data) - level) * 0.15;
      el.style.setProperty("--level", level.toFixed(3));
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [analyser]);
  return <div ref={ref} aria-hidden className="live-glow" />;
}
