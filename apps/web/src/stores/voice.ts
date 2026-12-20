import { Speech, type SpeechStatus, sentences } from "whisper-live-client";
import { create } from "zustand";
import { mediaKeys } from "@/lib/mediaKeys";
import { abbreviations, narrateBlocks, settled, speakable } from "@/lib/speakable";
import { rateOf, wavOf } from "@/lib/wav";
import { notify } from "@/stores/notices";
import { SPEECH_URL } from "@/stores/speech";

export const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];
/** How long a pause ends a hands-free question. */
export const PAUSES = [1000, 1500, 2000, 3000];
/** How long a hands-free conversation waits for the next question. */
export const QUIETS = [10_000, 20_000, 30_000, 60_000];

const SPOKEN_KEY = "paprish.speak-spoken";
const SPEED_KEY = "paprish.voice-speed";
const VOICE_KEY = "paprish.voice";
const PAUSE_KEY = "paprish.voice-pause";
const QUIET_KEY = "paprish.voice-quiet";
const CUES_KEY = "paprish.voice-cues";
const LANGUAGE_KEY = "paprish.dictation-language";

interface VoiceState {
  /** What is being read: an answer's message id, or a paper's key. */
  reading: string | null;
  /** The paper the reading belongs to, if any. */
  readingPaper: string | null;
  status: SpeechStatus;
  /** Index of the sentence being heard. */
  piece: number;
  speed: number;
  /** Read the answer aloud when the question was dictated. */
  speakSpoken: boolean;
  /** A voice the speech service lists; null for its own default. */
  voice: string | null;
  pauseMs: number;
  quietMs: number;
  /** Notes when the microphone opens and closes. */
  cues: boolean;
  /** The language dictation listens for; null lets the speech server tell. */
  language: string | null;
  /** The composer holding a hands-free conversation, if any. */
  talking: string | null;
  /** Bumped to open the microphone again for the next turn. */
  listenTick: number;
  setTalking: (owner: string | null) => void;
  listenAgain: () => void;
  setSpeakSpoken: (on: boolean) => void;
  setSpeed: (speed: number) => void;
  setVoice: (voice: string | null) => void;
  setPause: (ms: number) => void;
  setQuiet: (ms: number) => void;
  setCues: (on: boolean) => void;
  setLanguage: (code: string | null) => void;
  /** Reads a line in a voice, to hear it before choosing it. */
  sample: (voice: string) => void;
  /** `paper` lets its glossary's short forms be spelled out. */
  read: (id: string, text: string | string[], paper?: string) => void;
  /** Takes up a paper's glossary for reading it aloud. */
  learn: (paper: string, terms: { term: string; forms: string[] }[]) => void;
  /** Reads an answer while it is still being written; `write` gives it more and `close` ends it. */
  begin: (id: string, paper?: string) => void;
  write: (text: string) => void;
  close: () => void;
  /** Gives the reading under way the id its answer was saved with. */
  rename: (from: string, to: string) => void;
  stop: () => void;
  pause: () => void;
  resume: () => void;
  /** Steps back or forward by sentences. */
  step: (by: number) => void;
  /** Takes up the choices saved in this browser. */
  restore: () => void;
  /** Speaks text to one WAV file in the chosen voice and speed, as reading aloud would say it. */
  record: (text: string[], paper?: string) => Promise<Blob>;
  /** Taps the voice being played, for drawing it; null before anything has played. */
  analyser: () => AnalyserNode | null;
}

const speech = new Speech({ url: SPEECH_URL });
const lexicons = new Map<string, Set<string>>();
/** Text of a streamed answer not yet read, held until its sentence is whole. */
let streamed: { tail: string; say: (t: string) => string } | null = null;

export const useVoice = create<VoiceState>()((set, get) => {
  const showKeys = mediaKeys({
    play: () => get().resume(),
    pause: () => get().pause(),
    stop: () => get().stop(),
    step: (by) => get().step(by),
  });
  speech.subscribe(() => {
    const { status, piece, error } = speech.getState();
    set({ status, piece, reading: status === "idle" ? null : get().reading });
    const sampling = get().reading?.startsWith("sample:");
    showKeys(status === "idle" || sampling ? "none" : status === "paused" ? "paused" : "playing");
    if (status === "idle") speech.options = { ...speech.options, voice: get().voice ?? undefined };
    if (error) notify({ text: `Couldn't read aloud. ${error}` });
  });
  return {
    reading: null,
    readingPaper: null,
    status: "idle",
    piece: -1,
    speed: 1,
    speakSpoken: true,
    voice: null,
    pauseMs: 1500,
    quietMs: 10_000,
    cues: true,
    language: null,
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
    setVoice: (voice) => {
      if (voice) localStorage.setItem(VOICE_KEY, voice);
      else localStorage.removeItem(VOICE_KEY);
      set({ voice });
      speech.options = { ...speech.options, voice: voice ?? undefined };
    },
    setPause: (pauseMs) => {
      localStorage.setItem(PAUSE_KEY, String(pauseMs));
      set({ pauseMs });
    },
    setQuiet: (quietMs) => {
      localStorage.setItem(QUIET_KEY, String(quietMs));
      set({ quietMs });
    },
    setLanguage: (code) => {
      if (code) localStorage.setItem(LANGUAGE_KEY, code);
      else localStorage.removeItem(LANGUAGE_KEY);
      set({ language: code });
    },
    setCues: (on) => {
      localStorage.setItem(CUES_KEY, on ? "on" : "off");
      set({ cues: on });
    },
    sample: (voice) => {
      speech.stop();
      // The chosen voice comes back when the sample ends, in the subscriber.
      speech.options = { ...speech.options, voice };
      set({ reading: `sample:${voice}`, readingPaper: null });
      void speech.speak("This is how papers and answers will sound.");
    },
    learn: (paper, terms) => lexicons.set(paper, abbreviations(terms)),
    begin: (id, paper) => {
      const own = paper ? lexicons.get(paper) : undefined;
      speech.stop();
      speech.options = { ...speech.options, voice: get().voice ?? undefined };
      streamed = { tail: "", say: (t) => speakable(t, own) };
      set({ reading: id, readingPaper: paper ?? null });
      void speech.begin();
    },
    write: (text) => {
      if (!streamed) return;
      streamed.tail += text;
      const [ready, open] = settled(streamed.tail);
      const cut = sentences(narrateBlocks(ready));
      if (open) {
        // Text before an open block is whole; the block waits until it closes.
        streamed.tail = open;
        speech.add(cut.map(streamed.say).filter(Boolean));
        return;
      }
      // The last piece may still be growing, so only those before it are read.
      if (cut.length < 2) return;
      // The line break is kept, since a block can only start on a new line.
      streamed.tail = (cut.at(-1) ?? "") + (streamed.tail.endsWith("\n") ? "\n" : "");
      speech.add(cut.slice(0, -1).map(streamed.say));
    },
    close: () => {
      if (!streamed) return;
      speech.add(sentences(narrateBlocks(streamed.tail)).map(streamed.say));
      streamed = null;
      speech.close();
    },
    rename: (from, to) => {
      if (get().reading === from) set({ reading: to });
    },
    read: (id, text, paper) => {
      const own = paper ? lexicons.get(paper) : undefined;
      const say = (t: string) => speakable(t, own);
      const said = typeof text === "string" ? say(text) : text.map(say);
      if (typeof said === "string" ? !said : !said.some(Boolean)) return;
      // Stopped first, so the old reading's end does not clear the new one.
      streamed = null;
      speech.stop();
      speech.options = { ...speech.options, voice: get().voice ?? undefined };
      set({ reading: id, readingPaper: paper ?? null });
      void speech.speak(said);
    },
    stop: () => {
      streamed = null;
      speech.stop();
    },
    pause: () => speech.pause(),
    resume: () => speech.resume(),
    step: (by) => speech.seek(Math.max(0, get().piece + by)),
    analyser: () => speech.analyser,
    record: async (text, paper) => {
      const own = paper ? lexicons.get(paper) : undefined;
      const pieces = text.flatMap((t) => sentences(speakable(t, own))).filter(Boolean);
      const { voice, speed } = get();
      let rate = 0;
      const say = async (input: string) => {
        const response = await fetch(`${SPEECH_URL.replace(/\/+$/, "")}/v1/audio/speech`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ input, voice: voice ?? undefined, speed, response_format: "pcm" }),
        });
        if (!response.ok) throw new Error("Couldn't read the summary aloud.");
        rate ||= rateOf(response.headers.get("content-type"));
        return new Uint8Array(await response.arrayBuffer());
      };
      // A few at a time, in order: quick without crowding out reading aloud.
      const chunks: Uint8Array[] = [];
      for (let i = 0; i < pieces.length; i += 4)
        chunks.push(...(await Promise.all(pieces.slice(i, i + 4).map(say))));
      return wavOf(chunks, rate || 24000);
    },
    restore: () => {
      const speed = Number(localStorage.getItem(SPEED_KEY));
      const voice = localStorage.getItem(VOICE_KEY);
      const pauseMs = Number(localStorage.getItem(PAUSE_KEY));
      const quietMs = Number(localStorage.getItem(QUIET_KEY));
      set({
        speakSpoken: localStorage.getItem(SPOKEN_KEY) !== "off",
        cues: localStorage.getItem(CUES_KEY) !== "off",
        language: localStorage.getItem(LANGUAGE_KEY),
        voice,
        ...(PAUSES.includes(pauseMs) ? { pauseMs } : {}),
        ...(QUIETS.includes(quietMs) ? { quietMs } : {}),
      });
      speech.options = { ...speech.options, voice: voice ?? undefined };
      if (SPEEDS.includes(speed)) {
        set({ speed });
        speech.setSpeed(speed);
      }
    },
  };
});
