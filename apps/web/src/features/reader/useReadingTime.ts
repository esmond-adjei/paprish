import { type RefObject, useEffect, useRef } from "react";
import { useTabActive } from "@/components/TabActions";
import { useReading } from "@/stores/reading";
import { useVoice } from "@/stores/voice";

// Long enough to sit with a dense page without touching anything.
const IDLE_MS = 120_000;
const FLUSH_MS = 15_000;
const SIGNS = ["pointermove", "pointerdown", "wheel", "keydown", "scroll"] as const;

/** Counts time on the page in view, only while someone is really reading it or it is being read aloud. */
export function useReadingTime(
  paperId: string,
  page: number,
  container: RefObject<HTMLElement | null>,
  ready: boolean,
) {
  const active = useTabActive();
  const on = useReading((s) => s.on);
  const aloud = useVoice((s) => s.reading === `paper:${paperId}` && s.status === "speaking");
  const now = useRef({ page, aloud });
  now.current = { page, aloud };

  useEffect(() => {
    const el = container.current;
    if (!ready || !active || !on || !el) return;
    const stop = new AbortController();
    const { signal } = stop;
    let touched = Date.now();
    const touch = () => {
      touched = Date.now();
    };
    // The container's own listeners still hear it once its panel is popped out to another window.
    for (const name of SIGNS) {
      window.addEventListener(name, touch, { signal, passive: true, capture: true });
      el.addEventListener(name, touch, { signal, passive: true, capture: true });
    }
    const watching = () => {
      const own = el.ownerDocument;
      const looking = own.visibilityState === "visible" && el.clientHeight > 0;
      const here = document.hasFocus() || own.hasFocus();
      return looking && here && Date.now() - touched < IDLE_MS;
    };
    const count = (counting: string | null) => {
      if (useReading.getState().counting !== counting) useReading.setState({ counting });
    };
    let timer = 0;
    const { load, tick, flush } = useReading.getState();
    void load(paperId).then(() => {
      if (signal.aborted) return;
      let last = Date.now();
      timer = window.setInterval(() => {
        const at = Date.now();
        // Timers slow down in a hidden window, where only reading aloud goes on; longer gaps are the machine asleep.
        const most = now.current.aloud ? 65_000 : 2000;
        const gap = at - last;
        last = at;
        const counting = now.current.aloud || watching();
        count(counting ? paperId : null);
        if (counting && gap <= most) tick(paperId, now.current.page, gap / 1000);
      }, 1000);
    });
    const flushing = window.setInterval(() => void flush(), FLUSH_MS);
    const leave = () => void flush();
    window.addEventListener("pagehide", leave, { signal });
    document.addEventListener("visibilitychange", leave, { signal });
    return () => {
      stop.abort();
      window.clearInterval(timer);
      window.clearInterval(flushing);
      count(null);
      void flush();
    };
  }, [paperId, container, ready, active, on]);
}
