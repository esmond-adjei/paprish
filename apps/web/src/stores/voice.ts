import { Speech, type SpeechStatus } from "whisper-live-client";
import { create } from "zustand";
import { speakable } from "@/lib/speakable";
import { notify } from "@/stores/notices";

export const SPEECH_URL = process.env.NEXT_PUBLIC_SPEECH_URL ?? "http://localhost:8100";

export const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];

const SPOKEN_KEY = "paprish.speak-spoken";
const SPEED_KEY = "paprish.voice-speed";

interface VoiceState {
  /** What is being read: an answer's message id, or a paper's key. */
  reading: string | null;
  status: SpeechStatus;
  /** Index of the sentence being heard. */
  piece: number;
  speed: number;
  /** Read the answer aloud when the question was dictated. */
  speakSpoken: boolean;
  /** The composer holding a hands-free conversation, if any. */
  talking: string | null;
  /** Bumped to open the microphone again for the next turn. */
  listenTick: number;
  setTalking: (owner: string | null) => void;
  listenAgain: () => void;
  setSpeakSpoken: (on: boolean) => void;
  setSpeed: (speed: number) => void;
  read: (id: string, text: string | string[]) => void;
  stop: () => void;
  pause: () => void;
  resume: () => void;
  /** Steps back or forward by sentences. */
  step: (by: number) => void;
  /** Takes up the choices saved in this browser. */
  restore: () => void;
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
    speed: 1,
    speakSpoken: true,
    talking: null,
    listenTick: 0,
    setTalking: (talking) => set({ talking }),
    listenAgain: () => set((s) => ({ listenTick: s.listenTick + 1 })),
    setSpeakSpoken: (on) => {
      localStorage.setItem(SPOKEN_KEY, on ? "on" : "off");
      set({ speakSpoken: on });
    },
    setSpeed: (speed) => {
      localStorage.setItem(SPEED_KEY, String(speed));
      set({ speed });
      speech.setSpeed(speed);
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
    pause: () => speech.pause(),
    resume: () => speech.resume(),
    step: (by) => speech.seek(Math.max(0, get().piece + by)),
    restore: () => {
      const speed = Number(localStorage.getItem(SPEED_KEY));
      set({ speakSpoken: localStorage.getItem(SPOKEN_KEY) !== "off" });
      if (SPEEDS.includes(speed)) {
        set({ speed });
        speech.setSpeed(speed);
      }
    },
  };
});
