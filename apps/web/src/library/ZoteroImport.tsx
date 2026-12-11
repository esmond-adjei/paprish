"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, explain } from "@/lib/api";
import type { ZoteroImportResult, ZoteroStatus } from "@/types/library";
import { primaryButton } from "@/ui/Dialog";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function summary(r: ZoteroImportResult): string {
  const parts = [`Added ${plural(r.added, "paper")}`];
  if (r.annotations)
    parts.push(`${plural(r.annotations, "highlight or note", "highlights and notes")}`);
  if (r.skipped) parts.push(`${r.skipped} already here`);
  if (r.without_pdf) parts.push(`${r.without_pdf} without a PDF left out`);
  return `${parts.join(", ")}.`;
}

/** Reads the user's Zotero library (never writes to it) and imports chosen collections. */
export function ZoteroImport() {
  const [status, setStatus] = useState<ZoteroStatus | null>(null);
  const [whole, setWhole] = useState(true);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [annotations, setAnnotations] = useState(true);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ZoteroImportResult | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const load = () =>
    api
      .zotero()
      .then(setStatus)
      .catch((e) => setProblem(explain(e)));
  // biome-ignore lint/correctness/useExhaustiveDependencies: read once when the page opens
  useEffect(() => {
    load();
  }, []);

  if (problem && !status) return <p className="text-[14px] text-muted">{problem}</p>;
  if (!status) return <p className="text-[14px] text-muted">Looking for your Zotero library</p>;
  if (!status.found)
    return (
      <p className="text-[14px] text-body" data-testid="zotero">
        No Zotero library found at <code className="font-mono text-[13px]">{status.path}</code>. If
        yours is elsewhere, set <code className="font-mono text-[13px]">PAPRISH_ZOTERO_DIR</code> in
        the <code className="font-mono text-[13px]">.env</code> file to its data folder and restart
        Paprish.
      </p>
    );

  const collections = status.collections ?? [];
  const keys = whole ? [] : collections.filter((c) => chosen.has(c.key)).map((c) => c.key);
  const nothing = !whole && keys.length === 0;
  const toggle = (key: string) =>
    setChosen((was) => {
      const next = new Set(was);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const run = async () => {
    setBusy(true);
    setProblem(null);
    setResult(null);
    try {
      setResult(await api.importZotero({ collections: keys, annotations }));
      await load();
    } catch (e) {
      setProblem(explain(e));
    }
    setBusy(false);
  };

  return (
    <div className="text-[14px] text-body" data-testid="zotero">
      <p>
        Your library at <code className="font-mono text-[13px]">{status.path}</code> has{" "}
        {plural(status.with_pdf ?? 0, "paper")} with a PDF
        {status.imported ? `, ${status.imported} of them already here` : ""}. Paprish reads a copy
        and never changes Zotero. Importing again only adds what is new.
      </p>
      <div className="mt-3 divide-y divide-line border-y border-line">
        <label className="flex cursor-pointer items-center gap-3 px-1 py-2.5 text-ink hover:bg-hover">
          <input
            type="radio"
            name="zotero-scope"
            className="size-4 accent-[var(--accent)]"
            checked={whole}
            onChange={() => setWhole(true)}
          />
          <span className="flex-1">The whole library</span>
        </label>
        <label className="flex cursor-pointer items-center gap-3 px-1 py-2.5 text-ink hover:bg-hover">
          <input
            type="radio"
            name="zotero-scope"
            className="size-4 accent-[var(--accent)]"
            checked={!whole}
            disabled={!collections.length}
            onChange={() => setWhole(false)}
          />
          <span className="flex-1">Chosen collections</span>
        </label>
        {!whole &&
          collections.map((c) => (
            <label
              key={c.key}
              className="flex cursor-pointer items-center gap-3 py-2 pr-1 pl-8 text-ink hover:bg-hover"
            >
              <input
                type="checkbox"
                className="size-4 accent-[var(--accent)]"
                checked={chosen.has(c.key)}
                onChange={() => toggle(c.key)}
              />
              <span className="flex-1">{c.name}</span>
              <span className="text-[13px] text-muted">
                {c.with_pdf} of {plural(c.items, "item")} with a PDF
              </span>
            </label>
          ))}
      </div>
      <label className="mt-3 flex cursor-pointer items-center gap-3 px-1 py-1 text-ink">
        <input
          type="checkbox"
          className="size-4 accent-[var(--accent)]"
          checked={annotations}
          onChange={(e) => setAnnotations(e.target.checked)}
        />
        Bring my Zotero highlights and notes
      </label>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" className={primaryButton} disabled={busy || nothing} onClick={run}>
          {busy ? "Importing" : "Import"}
        </button>
        <span className="text-[13px] text-muted">
          Papers are ready to read once imported. Maps are built only when you ask.
        </span>
      </div>
      {(result || problem) && (
        <p role="status" className="mt-3 text-ink">
          {problem ?? (result && summary(result))}{" "}
          {result?.added ? (
            <Link href="/" className="text-accent underline underline-offset-2">
              Open the library
            </Link>
          ) : null}
        </p>
      )}
      {result?.failed?.length ? (
        <ul className="mt-2 list-disc pl-5 text-[13px] text-muted">
          {result.failed.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
