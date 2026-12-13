"use client";

import { AudioLines, Mic, MicOff } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import { useDictatedInput, useSpeechReady, useVoiceReady } from "whisper-live-client/react";
import { IconButton } from "@/components/ui/IconButton";
import { playCue } from "@/lib/cue";
import { notify } from "@/stores/notices";
import { SPEECH_URL as SPEECH, useVoice } from "@/stores/voice";

/** Quiet after the last words that counts as the end of a spoken question. */
const PAUSE_MS = 1500;
/** Silence that ends a hands-free conversation. */
const QUIET_MS = 10_000;

/** Speaks into a text box. Absent when the speech service is not running. */
export function Dictate({
  value,
  onChange,
  onToggle,
  onStart,
  onSend,
}: {
  value: string;
  onChange: (text: string) => void;
  onToggle: () => void;
  onStart?: () => void;
  /** Offers a hands-free conversation, which sends each question once the person pauses. */
  onSend?: () => void;
}) {
  const me = useId();
  const ready = useSpeechReady(SPEECH);
  const voiceReady = useVoiceReady(SPEECH);
  const { status, error, text, partial, toggle, stop, cancel } = useDictatedInput(value, onChange, {
    url: SPEECH,
  });
  const talking = useVoice((s) => s.talking === me);
  const reading = useVoice((s) => s.reading);
  const listenTick = useVoice((s) => s.listenTick);
  useEffect(() => {
    if (error) notify({ text: error.message });
  }, [error]);
  const hearing = status === "connecting" || status === "listening";
  const heard = useRef(false);
  const started = useRef(onStart);
  const send = useRef(onSend);
  useEffect(() => {
    started.current = onStart;
    send.current = onSend;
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

  useEffect(() => {
    if (!talking || status !== "listening") return;
    if (!text.trim()) {
      const quiet = window.setTimeout(() => {
        cancel();
        useVoice.getState().setTalking(null);
      }, QUIET_MS);
      return () => window.clearTimeout(quiet);
    }
    if (partial) return;
    const pause = window.setTimeout(async () => {
      await stop();
      // After the box has taken the last words.
      window.setTimeout(() => send.current?.(), 50);
    }, PAUSE_MS);
    return () => window.clearTimeout(pause);
  }, [talking, status, text, partial, stop, cancel]);

  // The next turn starts when the answer has been read, or when there was nothing to read.
  const wasReading = useRef(reading);
  const lastTick = useRef(listenTick);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only the end of a reading or a new tick reopens the microphone
  useEffect(() => {
    const ended = wasReading.current !== null && reading === null;
    const bumped = lastTick.current !== listenTick;
    wasReading.current = reading;
    lastTick.current = listenTick;
    if (talking && status === "idle" && (ended || bumped)) toggle();
  }, [reading, listenTick]);

  useEffect(
    () => () => {
      if (useVoice.getState().talking === me) useVoice.getState().setTalking(null);
    },
    [me],
  );

  const on = status !== "idle";
  if (!ready && !on) return null;
  return (
    <>
      {onSend && voiceReady && (
        <IconButton
          icon={AudioLines}
          label="Talk hands-free"
          pressed={talking}
          className="my-1.5"
          onClick={() => {
            const voice = useVoice.getState();
            if (talking) {
              voice.setTalking(null);
              voice.stop();
              if (on) cancel();
              return;
            }
            voice.setTalking(me);
            if (!on) toggle();
            onToggle();
          }}
        />
      )}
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
    </>
  );
}
