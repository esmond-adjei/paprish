"use client";

import { LocateFixed, Pause, Play, SkipBack, SkipForward } from "lucide-react";
import { IconButton } from "@/components/ui/IconButton";
import { Stop } from "@/components/ui/Stop";
import { VoiceWave } from "@/components/VoiceWave";
import { SPEEDS, useVoice } from "@/stores/voice";

/** A player for whatever is being read aloud: step, pause, speed and stop. */
export function SpeechControls({
  onFind,
  className = "",
  style,
}: {
  /** Goes to the words being heard, when they can be shown. */
  onFind?: () => void;
  className?: string;
  style?: React.CSSProperties;
}) {
  const status = useVoice((s) => s.status);
  const speed = useVoice((s) => s.speed);
  const voice = useVoice.getState();
  const paused = status === "paused";
  return (
    <div
      role="toolbar"
      aria-label="Reading aloud"
      style={style}
      className={`flex flex-col rounded-lg border border-line bg-surface p-0.5 ${className}`}
    >
      <VoiceWave className="mx-2 mt-1.5 mb-0.5 h-5 text-accent" />
      <div className="flex items-center gap-0.5">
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
        {onFind && (
          <IconButton
            icon={LocateFixed}
            size="sm"
            label="Go to the sentence being read"
            onClick={onFind}
          />
        )}
        <select
          aria-label="Reading speed"
          className="h-control-sm rounded-sm border-transparent bg-transparent px-1 text-caption text-body hover:bg-hover"
          value={speed}
          onChange={(e) => voice.setSpeed(Number(e.target.value))}
        >
          {SPEEDS.map((s) => (
            <option key={s} value={s}>
              {s}x
            </option>
          ))}
        </select>
        <IconButton icon={Stop} size="sm" label="Stop reading aloud" onClick={voice.stop} />
      </div>
    </div>
  );
}
