"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useDictatedInput } from "whisper-live-client/react";
import { playCue } from "@/lib/cue";
import { notify } from "@/stores/notices";
import { SPEECH_URL, useCanHear, useCanSpeak } from "@/stores/speech";
import { useVoice } from "@/stores/voice";

/** Speaking into a text box: dictation, and a hands-free conversation that sends each question by itself. */
export function useVoiceInput({
  value,
  onChange,
  focus,
  busy,
  onStart,
  onSend,
}: {
  value: string;
  onChange: (text: string) => void;
  focus: () => void;
  /** An answer is being written, so the microphone waits for it. */
  busy: boolean;
  onStart?: () => void;
  /** Offers a hands-free conversation, which sends each question once the person pauses. */
  onSend?: () => void;
}) {
  const me = useId();
  const ready = useCanHear();
  const voiceReady = useCanSpeak();
  const language = useVoice((s) => s.language);
  const { status, error, text, partial, analyser, toggle, stop, cancel } = useDictatedInput(
    value,
    onChange,
    { url: SPEECH_URL, language },
  );
  const talking = useVoice((s) => s.talking === me);
  const reading = useVoice((s) => s.reading);
  const listenTick = useVoice((s) => s.listenTick);
  const pauseMs = useVoice((s) => s.pauseMs);
  const quietMs = useVoice((s) => s.quietMs);
  const [muted, setMuted] = useState(false);
  const mutedNow = useRef(muted);
  useEffect(() => {
    mutedNow.current = muted;
  }, [muted]);
  // What the box held before dictating, to put back if the words are thrown away.
  const before = useRef("");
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
    if (useVoice.getState().cues) playCue(hearing ? "start" : "stop");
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
      }, quietMs);
      return () => window.clearTimeout(quiet);
    }
    if (partial) return;
    const pause = window.setTimeout(async () => {
      await stop();
      // After the box has taken the last words.
      window.setTimeout(() => send.current?.(), 50);
    }, pauseMs);
    return () => window.clearTimeout(pause);
  }, [talking, status, text, partial, stop, cancel, pauseMs, quietMs]);

  // The next turn starts when the answer has been read, or when there was nothing to read.
  const wasReading = useRef(reading);
  const lastTick = useRef(listenTick);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only the end of a reading or a new tick reopens the microphone
  useEffect(() => {
    const ended = wasReading.current !== null && reading === null;
    const bumped = lastTick.current !== listenTick;
    wasReading.current = reading;
    lastTick.current = listenTick;
    if (talking && !mutedNow.current && status === "idle" && (ended || bumped)) listen();
  }, [reading, listenTick]);

  useEffect(
    () => () => {
      if (useVoice.getState().talking === me) useVoice.getState().setTalking(null);
    },
    [me],
  );

  const listen = () => {
    before.current = value;
    toggle();
  };
  const on = status !== "idle";

  return {
    ready: ready || on,
    voiceReady,
    status,
    analyser,
    talking,
    muted,
    dictate: () => {
      if (on) void stop();
      else listen();
      focus();
    },
    /** Stops listening and waits until the last words are in the box. */
    finish: async () => {
      if (on) await stop();
    },
    /** Throws away what was said and puts the box back as it was. */
    discard: () => {
      cancel();
      onChange(before.current);
      focus();
    },
    startTalk: () => {
      useVoice.getState().setTalking(me);
      setMuted(false);
      if (!on) listen();
    },
    endTalk: () => {
      const voice = useVoice.getState();
      voice.setTalking(null);
      voice.stop();
      if (on) {
        cancel();
        onChange(before.current);
      }
      setMuted(false);
      focus();
    },
    toggleMute: () => {
      if (!muted) {
        setMuted(true);
        if (on) {
          cancel();
          onChange(before.current);
        }
        return;
      }
      setMuted(false);
      if (!on && !busy) listen();
    },
  };
}
