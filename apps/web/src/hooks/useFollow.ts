"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";

/** How far from the end a reader may be and still have it kept in view. */
const NEAR = 160;

/** Keeps a growing conversation at its end, unless the reader has scrolled up. */
export function useFollow() {
  const log = useRef<HTMLDivElement>(null);
  // Measured when the reader scrolls, not after text lands, so a big chunk never stops the follow.
  const following = useRef(true);
  const put = useRef(0);
  // Far enough from the end that the latest turn is out of sight.
  const [far, setFar] = useState(false);
  const onScroll = useCallback(() => {
    const el = log.current;
    if (!el) return;
    const left = el.scrollHeight - el.scrollTop - el.clientHeight;
    following.current = left < NEAR;
    setFar(left > el.clientHeight * 0.75);
  }, []);
  const follow = useCallback(() => {
    following.current = true;
    put.current = 0;
  }, []);
  // After every render, as each streamed piece makes one.
  useLayoutEffect(() => {
    const el = log.current;
    if (!el || !following.current) return;
    // The reader's scroll reaches the page before its event does, and must not be undone here.
    const most = el.scrollHeight - el.clientHeight;
    if (most >= put.current && put.current - el.scrollTop >= NEAR) {
      following.current = false;
      return;
    }
    el.scrollTop = el.scrollHeight;
    put.current = el.scrollTop;
  });
  return { log, far, onScroll, follow };
}
