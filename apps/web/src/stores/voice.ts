import { Speech, type SpeechStatus } from "whisper-live-client";
import { create } from "zustand";
import { speakable } from "@/lib/speakable";
import { notify } from "@/stores/notices";

export const SPEECH_URL = process.env.NEXT_PUBLIC_SPEECH_URL ?? "http://localhost:8100";

const KEY = "paprish.speak-spoken";

interface VoiceState {
  /** What is being read: an answer's message id, or a paper's key. */
  reading: string | null;
  status: SpeechStatus;
  /** Index of the sentence being heard, when a list of sentences is read. */
  piece: number;
  /** Read the answer aloud when the question was dictated. */
  speakSpoken: boolean;
  setSpeakSpoken: (on: boolean) => void;
  read: (id: string, text: string | string[]) => void;
  stop: () => void;
}

const speech = new Speech({ url: SPEECH_URL });

export const useVoice = create<VoiceState>()((set, get) => {
  speech.subscribe(() => {
    const { status, piece, error } = speech.getState();
    set({ status, piece, reading: status === "idle" ? null : get().reading });
    if (error) notify({ text: `Could not read aloud. ${error}` });
  });
  return {
    reading: null,
    status: "idle",
    piece: -1,
    speakSpoken: true,
    setSpeakSpoken: (on) => {
      localStorage.setItem(KEY, on ? "on" : "off");
      set({ speakSpoken: on });
    },
    read: (id, text) => {
      const said = typeof text === "string" ? speakable(text) : text.map(speakable);
      if (typeof said === "string" ? !said : !said.some(Boolean)) return;
      // Stopped first, so the old reading's end does not clear the new one.
      speech.stop();
      set({ reading: id });
      void speech.speak(said);
    },
    stop: () => speech.stop(),
  };
});

export const savedSpeakSpoken = () => localStorage.getItem(KEY) !== "off";
