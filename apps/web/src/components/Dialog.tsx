"use client";

import { type FormEvent, type ReactNode, useEffect, useRef } from "react";

export const button =
  "inline-flex h-9 items-center justify-center gap-2 border border-line-strong bg-surface px-3.5 text-[14px] text-ink hover:bg-hover disabled:text-icon disabled:hover:bg-surface";
export const primaryButton =
  "inline-flex h-9 items-center justify-center gap-2 border border-accent bg-accent px-3.5 text-[14px] text-on-accent hover:opacity-90 disabled:opacity-50";
export const field =
  "h-9 w-full border border-line-strong bg-surface px-3 text-[14px] text-ink placeholder:text-muted";

export interface DialogProps {
  title: string;
  action: string;
  onConfirm: () => void;
  onClose: () => void;
  children: ReactNode;
}

/** A modal question with one action; Esc and Cancel both close it. */
export function Dialog({ title, action, onConfirm, onClose, children }: DialogProps) {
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
      className="m-auto w-[26rem] max-w-[calc(100vw-2rem)] border border-line-strong bg-surface p-5 text-body backdrop:bg-black/40"
    >
      <form onSubmit={submit}>
        <h2 className="mb-3 font-sans text-[17px] font-medium">{title}</h2>
        <div className="text-[14px]">{children}</div>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className={button} onClick={() => ref.current?.close()}>
            Cancel
          </button>
          <button type="submit" className={primaryButton}>
            {action}
          </button>
        </div>
      </form>
    </dialog>
  );
}
