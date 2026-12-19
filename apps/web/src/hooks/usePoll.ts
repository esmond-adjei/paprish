"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export interface Poll<T> {
  data: T | null;
  error: unknown;
  refresh: () => void;
  /** Changes the loaded data at once, ahead of the next load. */
  edit: (change: (data: T) => T) => void;
}

/** Loads now and again after `delay(data)` ms; polling rather than a stream, so it survives server restarts. */
export function usePoll<T>(
  load: () => Promise<T>,
  delay: (data: T | null) => number,
  initial: T | null = null,
): Poll<T> {
  const [state, setState] = useState<{ data: T | null; error: unknown }>({
    data: initial,
    error: null,
  });
  const [tick, setTick] = useState(0);
  const latest = useRef({ load, delay });

  useEffect(() => {
    latest.current = { load, delay };
  });

  // biome-ignore lint/correctness/useExhaustiveDependencies: tick restarts the loop on refresh
  useEffect(() => {
    let alive = true;
    let timer = 0;
    const run = async () => {
      let data: T | null = null;
      try {
        data = await latest.current.load();
        const same = data;
        if (alive)
          setState((s) => (s.data === same && s.error === null ? s : { data: same, error: null }));
      } catch (error) {
        if (alive) setState((s) => ({ ...s, error }));
      }
      if (alive) timer = window.setTimeout(run, latest.current.delay(data));
    };
    run();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [tick]);

  const edit = useCallback(
    (change: (data: T) => T) =>
      setState((s) => (s.data === null ? s : { ...s, data: change(s.data) })),
    [],
  );
  return { ...state, refresh: useCallback(() => setTick((t) => t + 1), []), edit };
}
