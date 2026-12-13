"use client";

import { Mic, MicOff } from "lucide-react";
import { useEffect, useRef } from "react";
import { useDictatedInput, useSpeechReady } from "whisper-live-client/react";
import { IconButton } from "@/components/ui/IconButton";
import { playCue } from "@/lib/cue";
import { notify } from "@/stores/notices";

const SPEECH = process.env.NEXT_PUBLIC_SPEECH_URL ?? "http://localhost:8100";

/** Speaks into a text box. Absent when the speech service is not running. */
export function Dictate({
  value,
  onChange,
  onToggle,
}: {
  value: string;
  onChange: (text: string) => void;
  onToggle: () => void;
}) {
  const ready = useSpeechReady(SPEECH);
  const { status, error, toggle } = useDictatedInput(value, onChange, { url: SPEECH });
  useEffect(() => {
    if (error) notify({ text: error.message });
  }, [error]);
  const hearing = status === "connecting" || status === "listening";
  const heard = useRef(false);
  useEffect(() => {
    if (hearing === heard.current) return;
    heard.current = hearing;
    playCue(hearing ? "start" : "stop");
  }, [hearing]);

  const on = status !== "idle";
  if (!ready && !on) return null;
  return (
    <IconButton
      icon={on ? MicOff : Mic}
      label={on ? "Stop dictating" : "Dictate"}
      pressed={on}
      disabled={status === "finishing"}
      className="my-1.5"
      onClick={() => {
        toggle();
        onToggle();
      }}
    />
  );
}
