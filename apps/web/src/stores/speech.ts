import { useEffect } from "react";
import { getHealth, type Health } from "whisper-live-client";
import { create } from "zustand";
import { API } from "@/lib/api";

const ELSEWHERE = process.env.NEXT_PUBLIC_SPEECH_URL;
/** Speech runs inside Paprish unless this points at a whisper-live server. */
export const SPEECH_URL = ELSEWHERE ?? `${API}/speech`;
export const BUILT_IN = !ELSEWHERE;

interface SpeechState {
  /** undefined until asked, null when it cannot be reached. */
  health: Health | null | undefined;
  refresh: () => Promise<void>;
}

let asking: Promise<void> | null = null;
let again = 0;

export const useSpeech = create<SpeechState>()((set, get) => ({
  health: undefined,
  refresh: () => {
    asking ??= getHealth(SPEECH_URL)
      .catch(() => null)
      .then((health) => {
        asking = null;
        set({ health });
        window.clearTimeout(again);
        if (health?.status === "loading") again = window.setTimeout(get().refresh, 3000);
      });
    return asking;
  },
}));

/** What speech can do now, asked again whenever the window gets focus. */
export function useSpeechHealth() {
  const health = useSpeech((s) => s.health);
  const refresh = useSpeech((s) => s.refresh);
  useEffect(() => {
    void refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [refresh]);
  return health;
}

export const useCanHear = () => useSpeechHealth()?.ready ?? false;
export const useCanSpeak = () => useSpeechHealth()?.speech?.ready ?? false;
