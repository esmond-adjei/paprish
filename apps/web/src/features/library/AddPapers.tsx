"use client";

import { Library, Link2, type LucideIcon, Plus, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { OnTop } from "@/components/OnTop";
import { Button } from "@/components/ui/Button";
import { useTooltip } from "@/components/ui/Tooltip";
import { api, explain } from "@/lib/api";
import type { PaperRecord } from "@/types/library";

/** A fresh page with a plus on it; pointing at it peels its corner back. */
function AddButton({ onClick }: { onClick: () => void }) {
  const { anchor, node } = useTooltip("Add papers");
  return (
    <>
      <button
        type="button"
        aria-label="Add papers"
        aria-haspopup="dialog"
        {...anchor}
        onClick={onClick}
        className={`${anchor.className} add-page group relative ml-1 grid aspect-4/5 h-control shrink-0 place-items-center text-on-accent`}
      >
        <span aria-hidden className="add-sheet absolute inset-0 rounded-sm bg-accent" />
        <span aria-hidden className="add-fold absolute top-0 right-0 rounded-bl-xs" />
        <Plus
          className="relative mt-1 size-3.5 transition-transform duration-200 ease-(--ease) group-hover:rotate-90 group-active:scale-90"
          strokeWidth={2.5}
          aria-hidden
        />
      </button>
      {node}
    </>
  );
}

/** One button that opens every way to add papers: an arXiv link, PDFs, or Zotero, in a modal like the map's search. */
export function AddPapers({
  open,
  onOpenChange,
  onAdded,
  onFiles,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdded: (paper: PaperRecord) => Promise<void> | void;
  onFiles: (files: File[]) => void;
}) {
  const router = useRouter();
  const picker = useRef<HTMLInputElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    requestAnimationFrame(() => input.current?.focus());
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onOpenChange(false);
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [open, onOpenChange]);

  const close = () => {
    onOpenChange(false);
    setProblem(null);
  };

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!link.trim() || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const { paper } = await api.addArxiv(link.trim());
      await onAdded(paper);
      setLink("");
      close();
    } catch (err) {
      setProblem(
        (err as { status?: number }).status === 422
          ? "That isn't an arXiv link. Paste one like arxiv.org/abs/1706.03762, or add the PDF instead."
          : explain(err),
      );
    } finally {
      setBusy(false);
    }
  };

  const option = (Icon: LucideIcon, label: string, hint: string, onClick: () => void) => (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-hover focus-visible:bg-hover focus-visible:outline-none"
    >
      <Icon className="size-4 shrink-0 text-icon" strokeWidth={1.75} aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block text-ui text-ink">{label}</span>
        <span className="block text-caption text-muted">{hint}</span>
      </span>
    </button>
  );

  return (
    <>
      <AddButton onClick={() => onOpenChange(true)} />
      {open && (
        <OnTop>
          <div className="fixed inset-0 z-50 flex justify-center bg-ink/10 pt-[12vh]">
            <button
              type="button"
              aria-label="Close"
              className="absolute inset-0 cursor-default"
              onClick={close}
              tabIndex={-1}
            />
            <div
              id="add-papers"
              role="dialog"
              aria-modal="true"
              aria-label="Add papers"
              data-presence="open"
              className="relative h-fit w-[min(560px,92vw)] rounded-lg border border-line-strong bg-surface text-body shadow-overlay"
            >
              <form
                onSubmit={add}
                className="flex items-center gap-3 border-b border-line pr-2 pl-4"
              >
                <Link2 className="size-5 shrink-0 text-icon" strokeWidth={1.75} aria-hidden />
                <input
                  ref={input}
                  value={link}
                  onChange={(e) => setLink(e.target.value)}
                  aria-label="arXiv link or id"
                  placeholder="Paste an arXiv link or id, like 1706.03762"
                  autoComplete="off"
                  spellCheck={false}
                  className="h-14 min-w-0 flex-1 bg-transparent text-reading text-ink outline-none placeholder:text-muted"
                />
                <Button type="submit" loading={busy} disabled={!link.trim()}>
                  Add
                </Button>
              </form>
              {problem && (
                <p role="alert" className="border-b border-line px-4 py-2 text-caption text-danger">
                  {problem}
                </p>
              )}
              <div className="py-1.5">
                {option(Upload, "Upload PDFs", "Or drop them anywhere on the library", () => {
                  close();
                  picker.current?.click();
                })}
                {option(Library, "Import from Zotero", "Import a collection with its PDFs", () => {
                  close();
                  router.push("/settings#zotero");
                })}
              </div>
            </div>
          </div>
        </OnTop>
      )}
      <input
        ref={picker}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        hidden
        data-testid="file"
        onChange={(e) => {
          onFiles([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
    </>
  );
}
