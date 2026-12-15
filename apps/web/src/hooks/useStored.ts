import { useCallback, useState } from "react";

/** localStorage's value, or null where storage is blocked. */
export const readStored = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

/** A choice kept in localStorage; read on first render, so only for parts drawn after hydration. */
export function useStored<T extends string>(key: string, initial: T, allowed: readonly T[]) {
  const [value, setValue] = useState<T>(() => {
    const saved = readStored(key) as T | null;
    return saved && allowed.includes(saved) ? saved : initial;
  });
  const set = useCallback(
    (next: T) => {
      localStorage.setItem(key, next);
      setValue(next);
    },
    [key],
  );
  return [value, set] as const;
}

const FLAG = ["1", "0"] as const;

/** An on/off setting kept in localStorage, as `useStored`. */
export function useStoredFlag(key: string, initial: boolean) {
  const [value, set] = useStored(key, initial ? "1" : "0", FLAG);
  const setFlag = useCallback((on: boolean) => set(on ? "1" : "0"), [set]);
  return [value === "1", setFlag] as const;
}
