import { type RefObject, useEffect, useRef } from "react";

/** The one search shortcut, shown wherever a search can be reached. */
export const SEARCH_KEY = "Ctrl K";

interface Search {
  region: () => Element | null;
  open: () => void;
  /** Which search wins when the last place clicked or focused holds none. */
  rank: number;
}

const searches = new Set<Search>();
// The last place clicked or focused, whichever came later: focus can linger in a panel after a click elsewhere.
let lastTouched: Element[] = [];
let listening = false;

const shown = (el: Element) =>
  el.isConnected && !el.closest("[inert]") && el.getClientRects().length > 0;

/** The search of the innermost region around the last place touched, else the highest ranked one shown. */
export function pick(): Search | undefined {
  const focus = document.activeElement;
  // A control that went away when used, such as a close button, leaves its still-present ancestors.
  const here =
    lastTouched.find((el) => el.isConnected && el !== document.body) ??
    (focus !== document.body ? focus : null);
  const live = [...searches].filter((s) => {
    const r = s.region();
    return r && shown(r);
  });
  const holding = here ? live.filter((s) => s.region()?.contains(here)) : [];
  if (holding.length)
    return holding.reduce((a, b) => {
      const inner = b.region();
      return inner && a.region()?.contains(inner) ? b : a;
    });
  return live.sort((a, b) => b.rank - a.rank)[0];
}

function listen() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  const touch = (e: Event) => {
    lastTouched = e.composedPath().filter((t): t is Element => t instanceof Element);
  };
  window.addEventListener("pointerdown", touch, true);
  window.addEventListener(
    "focusin",
    (e) => {
      // A click hands focus to the panel around it; the spot clicked says more.
      const inner = lastTouched[0];
      if (!(inner?.isConnected && (e.target as Element).contains(inner))) touch(e);
    },
    true,
  );
  window.addEventListener("keydown", (e) => {
    const key = e.key.toLowerCase();
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || (key !== "k" && key !== "f")) return;
    const search = pick();
    if (!search) return;
    e.preventDefault();
    search.open();
  });
}

/** Lets Ctrl K (or Ctrl F) open this search while its region is where the reader is. */
export function useSearchKey(
  region: RefObject<Element | null> | (() => Element | null),
  open: () => void,
  rank = 0,
) {
  const latest = useRef(open);
  useEffect(() => {
    latest.current = open;
  });
  useEffect(() => {
    listen();
    const search: Search = {
      region: typeof region === "function" ? region : () => region.current,
      open: () => latest.current(),
      rank,
    };
    searches.add(search);
    return () => {
      searches.delete(search);
    };
  }, [region, rank]);
}
