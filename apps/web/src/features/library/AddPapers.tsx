"use client";

import { Library, Link2, Plus, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { type CSSProperties, type FormEvent, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { api, explain } from "@/lib/api";

const ANCHOR = { "--anchor": "--add-papers" } as CSSProperties;

/** One button that opens every way to add papers: an arXiv link, PDFs, or Zotero. */
export function AddPapers({
  onAdded,
  onFiles,
}: {
  onAdded: (id: string) => Promise<void> | void;
  onFiles: (files: File[]) => void;
}) {
  const router = useRouter();
  const picker = useRef<HTMLInputElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!link.trim() || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const { paper } = await api.addArxiv(link.trim());
      await onAdded(paper.id);
      setLink("");
      pop.current?.hidePopover();
    } catch (err) {
      setProblem(
        (err as { status?: number }).status === 422
          ? "That is not an arXiv link. Paste one like arxiv.org/abs/1706.03762, or add the PDF instead."
          : explain(err),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button
        variant="primary"
        icon={Plus}
        popoverTarget="add-papers"
        className="tooltip-anchor"
        style={ANCHOR}
      >
        Add papers
      </Button>
      <div
        ref={pop}
        id="add-papers"
        role="dialog"
        aria-label="Add papers"
        popover="auto"
        style={ANCHOR}
        className="anchored w-80 rounded-md border border-line-strong bg-surface p-4 text-body"
      >
        <div className="grid gap-4">
          <form className="grid gap-2" onSubmit={add}>
            <div className="flex items-end gap-2">
              <TextField
                label="arXiv link or id"
                placeholder="2401.01234"
                className="flex-1"
                value={link}
                onChange={(e) => setLink(e.target.value)}
                autoComplete="off"
                spellCheck={false}
              />
              <Button type="submit" icon={Link2} loading={busy} disabled={!link.trim()}>
                Add
              </Button>
            </div>
            {problem && (
              <p role="alert" className="text-caption text-danger">
                {problem}
              </p>
            )}
          </form>
          <div className="grid gap-1 border-t border-line pt-3">
            <Button
              variant="ghost"
              icon={Upload}
              className="justify-start"
              onClick={() => {
                pop.current?.hidePopover();
                picker.current?.click();
              }}
            >
              Upload PDFs
            </Button>
            <Button
              variant="ghost"
              icon={Library}
              className="justify-start"
              onClick={() => router.push("/settings#zotero")}
            >
              Import from Zotero
            </Button>
          </div>
        </div>
      </div>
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
