"use client";

import { type FormEvent, type ReactNode, useEffect, useRef } from "react";
import { Button } from "./ui/Button";

export const field =
  "h-control w-full min-w-0 rounded-sm border border-edge bg-surface px-3 text-ui text-ink outline-none placeholder:text-muted focus:border-accent";

export interface DialogProps {
  title: string;
  action: string;
  onConfirm: () => void;
  onClose: () => void;
  /** For actions that delete. */
  danger?: boolean;
  children: ReactNode;
}

/** A modal question with one action; Esc and Cancel both close it. */
export function Dialog({ title, action, onConfirm, onClose, danger, children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onConfirm();
  };
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onKeyDown={(e) => e.stopPropagation()}
      aria-label={title}
      className="overlay m-auto w-[26rem] max-w-[calc(100vw-2rem)] rounded-lg border border-line-strong bg-surface p-5 text-body"
    >
      <form onSubmit={submit}>
        <h2 className="mb-3 font-sans text-title font-medium text-ink">{title}</h2>
        <div className="text-ui">{children}</div>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => ref.current?.close()}>
            Cancel
          </Button>
          <Button type="submit" variant={danger ? "danger" : "primary"}>
            {action}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
