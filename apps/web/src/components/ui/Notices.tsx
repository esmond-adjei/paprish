"use client";

import { X } from "lucide-react";
import { useEffect, useRef } from "react";
import { type Notice, useNotices } from "@/stores/notices";
import { Button } from "./Button";
import { IconButton } from "./IconButton";

/** Quiet messages at the foot of the window, for undo and for work that finished elsewhere. */
export function Notices() {
  const notices = useNotices((s) => s.notices);
  return (
    <section
      aria-label="Notices"
      aria-live="polite"
      className="pointer-events-none fixed bottom-10 left-4 z-(--layer-toast) flex w-[min(26rem,calc(100vw-2rem))] flex-col gap-2"
    >
      {notices.map((n) => (
        <Item key={n.id} notice={n} />
      ))}
    </section>
  );
}

function Item({ notice }: { notice: Notice }) {
  const timer = useRef(0);
  const dismiss = () => useNotices.getState().dismiss(notice.id);
  const start = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(dismiss, notice.ms);
  };
  const hold = () => window.clearTimeout(timer.current);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the timer starts once per notice
  useEffect(() => {
    start();
    return hold;
  }, []);

  return (
    <div
      data-presence="open"
      role="status"
      className="pointer-events-auto flex min-h-control-lg items-center gap-2 rounded-md border border-line-strong bg-surface py-1 pr-1 pl-3 text-ui text-ink shadow-overlay"
      onPointerEnter={hold}
      onPointerLeave={start}
      onFocus={hold}
      onBlur={start}
    >
      <p className="min-w-0 flex-1">{notice.text}</p>
      {notice.action && (
        <Button
          variant="ghost"
          className="text-accent"
          onClick={() => {
            useNotices.getState().dismiss(notice.id, true);
            notice.action?.run();
          }}
        >
          {notice.action.label}
        </Button>
      )}
      <IconButton icon={X} size="sm" label="Dismiss" onClick={dismiss} />
    </div>
  );
}
