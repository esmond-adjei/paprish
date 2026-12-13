"use client";

import { Pause, Play, SkipBack, SkipForward, Square } from "lucide-react";
import { IconButton } from "@/components/ui/IconButton";
import { SPEEDS, useVoice } from "@/stores/voice";

/** A player for whatever is being read aloud: step, pause, speed and stop. */
export function SpeechControls({ className = "" }: { className?: string }) {
  const status = useVoice((s) => s.status);
  const speed = useVoice((s) => s.speed);
  const voice = useVoice.getState();
  const paused = status === "paused";
  return (
    <div
      role="toolbar"
      aria-label="Reading aloud"
      className={`flex items-center gap-0.5 rounded-md border border-line bg-surface p-0.5 ${className}`}
    >
      <IconButton
        icon={SkipBack}
        size="sm"
        label="Previous sentence"
        onClick={() => voice.step(-1)}
      />
      <IconButton
        icon={paused ? Play : Pause}
        size="sm"
        label={paused ? "Go on reading" : "Pause reading"}
        onClick={paused ? voice.resume : voice.pause}
      />
      <IconButton
        icon={SkipForward}
        size="sm"
        label="Next sentence"
        onClick={() => voice.step(1)}
      />
      <select
        aria-label="Reading speed"
        className="h-control-sm rounded-sm bg-transparent px-1 font-mono text-caption text-body hover:bg-hover"
        value={speed}
        onChange={(e) => voice.setSpeed(Number(e.target.value))}
      >
        {SPEEDS.map((s) => (
          <option key={s} value={s}>
            {s}x
          </option>
        ))}
      </select>
      <IconButton icon={Square} size="sm" label="Stop reading aloud" onClick={voice.stop} />
    </div>
  );
}
