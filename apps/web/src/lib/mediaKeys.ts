import { wavOf } from "./wav";

interface Controls {
  play: () => void;
  pause: () => void;
  stop: () => void;
  step: (by: number) => void;
}

const RATE = 8000;
/** Browsers ignore sounds under 5 s when choosing what the media keys control. */
const SECONDS = 10;

/** Lets the keyboard, headphones and lock screen control the voice; returns what to call as its state changes. */
export function mediaKeys({ play, pause, stop, step }: Controls) {
  let silence: HTMLAudioElement | null = null;
  let last = "none";

  return (state: MediaSessionPlaybackState) => {
    if (state === last || !("mediaSession" in navigator)) return;
    const session = navigator.mediaSession;
    const starting = last === "none";
    last = state;
    session.playbackState = state;
    if (state === "none") {
      silence?.pause();
      session.metadata = null;
      for (const action of ACTIONS) session.setActionHandler(action, null);
      return;
    }
    if (starting) {
      const title = document.title.replace(/, Paprish$/, "");
      session.metadata = new MediaMetadata({ title, artist: "Reading aloud" });
      // Without this the device shows the length of the silent sound.
      session.setPositionState({ duration: Number.POSITIVE_INFINITY });
      session.setActionHandler("play", play);
      session.setActionHandler("pause", pause);
      session.setActionHandler("stop", stop);
      session.setActionHandler("previoustrack", () => step(-1));
      session.setActionHandler("nexttrack", () => step(1));
    }
    // The voice plays through Web Audio, which gets no media keys; a silent looping element does.
    if (!silence) {
      silence = new Audio(URL.createObjectURL(wavOf([new Uint8Array(RATE * SECONDS * 2)], RATE)));
      silence.loop = true;
    }
    if (state === "playing") void silence.play().catch(() => {});
    else silence.pause();
  };
}

const ACTIONS = ["play", "pause", "stop", "previoustrack", "nexttrack"] as const;
