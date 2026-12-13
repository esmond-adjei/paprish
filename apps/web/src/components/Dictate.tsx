"use client";

import { Mic, MicOff } from "lucide-react";
import { useEffect, useRef } from "react";
import { useDictatedInput, useSpeechReady } from "whisper-live-client/react";
import { IconButton } from "@/components/ui/IconButton";
import { playCue } from "@/lib/cue";
import { notify } from "@/stores/notices";
import { SPEECH_URL as SPEECH, useVoice } from "@/stores/voice";

/** Speaks into a text box. Absent when the speech service is not running. */
export function Dictate({
  value,
  onChange,
  onToggle,
  onStart,
}: {
  value: string;
  onChange: (text: string) => void;
  onToggle: () => void;
  onStart?: () => void;
}) {
  const ready = useSpeechReady(SPEECH);
  const { status, error, toggle } = useDictatedInput(value, onChange, { url: SPEECH });
  useEffect(() => {
    if (error) notify({ text: error.message });
  }, [error]);
  const hearing = status === "connecting" || status === "listening";
  const heard = useRef(false);
  const started = useRef(onStart);
  useEffect(() => {
    started.current = onStart;
  });
  useEffect(() => {
    if (hearing === heard.current) return;
    heard.current = hearing;
    playCue(hearing ? "start" : "stop");
    if (hearing) {
      // Reading aloud would talk over the person and into the microphone.
      useVoice.getState().stop();
      started.current?.();
    }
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
