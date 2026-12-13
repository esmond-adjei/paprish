import { Speech, type SpeechStatus } from "whisper-live-client";
import { create } from "zustand";
import { speakable } from "@/lib/speakable";
import { notify } from "@/stores/notices";

export const SPEECH_URL = process.env.NEXT_PUBLIC_SPEECH_URL ?? "http://localhost:8100";

const KEY = "paprish.speak-spoken";

interface VoiceState {
  /** The answer being read, by message id. */
  reading: string | null;
  status: SpeechStatus;
  /** Read the answer aloud when the question was dictated. */
  speakSpoken: boolean;
  setSpeakSpoken: (on: boolean) => void;
  read: (id: string, text: string) => void;
  stop: () => void;
}

const speech = new Speech({ url: SPEECH_URL });

export const useVoice = create<VoiceState>()((set, get) => {
  speech.subscribe(() => {
    const { status, error } = speech.getState();
    set({ status, reading: status === "idle" ? null : get().reading });
    if (error) notify({ text: `Could not read the answer aloud. ${error}` });
  });
  return {
    reading: null,
    status: "idle",
    speakSpoken: true,
    setSpeakSpoken: (on) => {
      localStorage.setItem(KEY, on ? "on" : "off");
      set({ speakSpoken: on });
    },
    read: (id, text) => {
      const said = speakable(text);
      if (!said) return;
      // Stopped first, so the old reading's end does not clear the new one.
      speech.stop();
      set({ reading: id });
      void speech.speak(said);
    },
    stop: () => speech.stop(),
  };
});

export const savedSpeakSpoken = () => localStorage.getItem(KEY) !== "off";
