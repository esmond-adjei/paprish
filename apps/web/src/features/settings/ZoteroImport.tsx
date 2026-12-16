"use client";

import Link from "next/link";
import { type FormEvent, useEffect, useState } from "react";
import { field } from "@/components/Dialog";
import { Button } from "@/components/ui/Button";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { api, explain } from "@/lib/api";
import type { ZoteroImportResult, ZoteroStatus } from "@/types/library";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function summary(r: ZoteroImportResult): string {
  const parts = [`Added ${plural(r.added, "paper")}`];
  if (r.annotations)
    parts.push(`${plural(r.annotations, "highlight or comment", "highlights and comments")}`);
  if (r.skipped) parts.push(`${r.skipped} already here`);
  if (r.without_pdf) parts.push(`${r.without_pdf} without a PDF left out`);
  return `${parts.join(", ")}.`;
}

type Where = "computer" | "web";
const WHERE_KEY = "paprish.zotero-source";

/** Reads the user's Zotero library, on this computer or on zotero.org, and imports chosen collections. */
export function ZoteroImport() {
  const [where, setWhere] = useState<Where>("computer");
  useEffect(() => {
    if (localStorage.getItem(WHERE_KEY) === "web") setWhere("web");
  }, []);
  return (
    <div className="grid gap-4">
      <SegmentedControl
        label="Where your Zotero library is"
        size="sm"
        options={[
          { value: "computer", label: "On this computer" },
          { value: "web", label: "On zotero.org" },
        ]}
        value={where}
        onChange={(w) => {
          localStorage.setItem(WHERE_KEY, w);
          setWhere(w as Where);
        }}
      />
      <Importer key={where} where={where} />
    </div>
  );
}

function Importer({ where }: { where: Where }) {
  const [status, setStatus] = useState<ZoteroStatus | null>(null);
  const [whole, setWhole] = useState(true);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [annotations, setAnnotations] = useState(true);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ZoteroImportResult | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const load = () =>
    (where === "web" ? api.zoteroWeb() : api.zotero())
      .then(setStatus)
      .catch((e) => setProblem(explain(e)));
  // biome-ignore lint/correctness/useExhaustiveDependencies: read once when the page opens
  useEffect(() => {
    load();
  }, []);

  if (problem && !status) return <p className="text-ui text-muted">{problem}</p>;
  if (!status) return <p className="text-ui text-muted">Looking for your Zotero library</p>;
  const changed = (next: ZoteroStatus) => {
    setStatus(next);
    setResult(null);
    setChosen(new Set());
  };
  const folder =
    where === "web" ? (
      <Account status={status} onChange={changed} />
    ) : (
      <Folder status={status} onChange={changed} />
    );
  if (!status.found)
    return (
      <div className="text-ui text-body" data-testid="zotero">
        {folder}
      </div>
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
      setResult(await api.importZotero({ source: where, collections: keys, annotations }));
      await load();
    } catch (e) {
      setProblem(explain(e));
    }
    setBusy(false);
  };

  return (
    <div className="text-ui text-body" data-testid="zotero">
      {folder}
      <p className="mt-3">
        Your library has {plural(status.with_pdf ?? 0, "paper")} with a PDF
        {status.imported ? `, ${status.imported} of them already here` : ""}.{" "}
        {where === "web"
          ? "PDFs are downloaded from zotero.org. Your Zotero library is not changed."
          : "Papers are copied from Zotero. Your Zotero library is not changed."}{" "}
        Import again to add only new papers.
      </p>
      {status.files === false && (
        <p className="mt-2 text-ink">
          This key gives access to your library but not its files, so PDFs can't be imported. Create
          a key that allows file access.
        </p>
      )}
      <div className="mt-3 divide-y divide-line border-y border-line">
        <label className="flex min-h-row cursor-pointer items-center gap-3 px-2 text-ui text-ink hover:bg-hover has-checked:bg-selected">
          <input
            type="radio"
            name="zotero-scope"
            className="size-4 cursor-pointer"
            checked={whole}
            onChange={() => setWhole(true)}
          />
          <span className="flex-1">The whole library</span>
        </label>
        <label className="flex min-h-row cursor-pointer items-center gap-3 px-2 text-ui text-ink hover:bg-hover has-checked:bg-selected">
          <input
            type="radio"
            name="zotero-scope"
            className="size-4 cursor-pointer"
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
              className="flex min-h-row cursor-pointer items-center gap-3 pr-2 pl-9 text-ui text-ink hover:bg-hover"
            >
              <input
                type="checkbox"
                className="size-4 cursor-pointer"
                checked={chosen.has(c.key)}
                onChange={() => toggle(c.key)}
              />
              <span className="flex-1">{c.name}</span>
              <span className="text-caption text-muted">
                {c.with_pdf} of {plural(c.items, "item")} with a PDF
              </span>
            </label>
          ))}
      </div>
      <label className="mt-3 flex min-h-row cursor-pointer items-center gap-3 px-2 text-ui text-ink">
        <input
          type="checkbox"
          className="size-4 cursor-pointer"
          checked={annotations}
          onChange={(e) => setAnnotations(e.target.checked)}
        />
        Import my Zotero highlights and comments
      </label>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button variant="primary" disabled={busy || nothing} onClick={run}>
          {busy ? "Importing" : "Import"}
        </Button>
        <span className="text-caption text-muted">
          Papers are ready to read as soon as they are imported. Maps are built only when you ask
          for them.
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
        <ul className="mt-2 list-disc pl-5 text-caption text-muted">
          {result.failed.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** The zotero.org account a private key opens; the key stays with the API once saved. */
function Account({
  status,
  onChange,
}: {
  status: ZoteroStatus;
  onChange: (next: ZoteroStatus) => void;
}) {
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const apply = async (next: () => Promise<ZoteroStatus>) => {
    setBusy(true);
    setProblem(null);
    try {
      onChange(await next());
      setDraft("");
    } catch (e) {
      setProblem(explain(e));
    }
    setBusy(false);
  };
  const disconnect = () =>
    void apply(async () => {
      await api.disconnectZoteroWeb();
      return api.zoteroWeb();
    });

  if (status.account)
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-muted">
          Connected as <span className="text-ink">{status.account}</span>
        </span>
        <span className="ml-auto">
          <Button disabled={busy} onClick={disconnect}>
            Disconnect
          </Button>
        </span>
        {status.error && (
          <p role="alert" className="w-full text-ink">
            {status.error}
          </p>
        )}
        {problem && (
          <p role="alert" className="w-full text-ink">
            {problem}
          </p>
        )}
      </div>
    );

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (draft.trim()) void apply(() => api.connectZoteroWeb(draft));
      }}
    >
      <p className="mb-2">
        Reach a library kept on another computer through zotero.org. Make a private key at{" "}
        <a
          href="https://www.zotero.org/settings/keys/new"
          target="_blank"
          rel="noreferrer"
          className="text-accent underline underline-offset-2"
        >
          zotero.org/settings/keys
        </a>{" "}
        that allows library and file access, then paste it here. The key is stored on your computer
        and used only to read from Zotero.
      </p>
      <label htmlFor="zotero-key" className="mb-1 block text-muted">
        Private key
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          id="zotero-key"
          type="password"
          className={`${field} min-w-64 flex-1 font-mono text-caption`}
          value={draft}
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => setDraft(e.target.value)}
        />
        <Button variant="primary" type="submit" disabled={busy || draft.trim().length < 8}>
          {busy ? "Checking" : "Connect"}
        </Button>
      </div>
      {problem && (
        <p role="alert" className="mt-2 text-ink">
          {problem}
        </p>
      )}
    </form>
  );
}

/** Where Paprish reads Zotero from; any folder holding zotero.sqlite can be chosen, changed or reset. */
function Folder({
  status,
  onChange,
}: {
  status: ZoteroStatus;
  onChange: (next: ZoteroStatus) => void;
}) {
  const [editing, setEditing] = useState(!status.found);
  const [draft, setDraft] = useState(status.path);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const custom = Boolean(status.default_path) && status.path !== status.default_path;

  const apply = async (next: Promise<ZoteroStatus>) => {
    setBusy(true);
    setProblem(null);
    try {
      const s = await next;
      onChange(s);
      setDraft(s.path);
      setEditing(!s.found);
    } catch (e) {
      setProblem(explain(e));
    }
    setBusy(false);
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (draft.trim()) void apply(api.setZoteroFolder(draft));
  };

  if (!editing)
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-muted">Library folder</span>
        <code className="min-w-0 font-mono text-caption break-all text-ink">{status.path}</code>
        <span className="ml-auto flex gap-2">
          {custom && (
            <Button disabled={busy} onClick={() => void apply(api.resetZoteroFolder())}>
              Use the default
            </Button>
          )}
          <Button onClick={() => setEditing(true)}>Change</Button>
        </span>
        {problem && (
          <p role="alert" className="w-full text-ink">
            {problem}
          </p>
        )}
      </div>
    );

  return (
    <form onSubmit={save}>
      {!status.found && (
        <p className="mb-2">
          No Zotero library found at{" "}
          <code className="font-mono text-caption break-all">{status.path}</code>. Choose the folder
          that holds <code className="font-mono text-caption">zotero.sqlite</code>; in Zotero, find
          it under Settings, Advanced, Files and Folders, Data Directory Location.
        </p>
      )}
      <label htmlFor="zotero-folder" className="mb-1 block text-muted">
        Library folder
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          id="zotero-folder"
          className={`${field} min-w-64 flex-1 font-mono text-caption`}
          value={draft}
          spellCheck={false}
          autoComplete="off"
          placeholder={status.default_path || "~/Zotero"}
          onChange={(e) => setDraft(e.target.value)}
        />
        <Button variant="primary" type="submit" disabled={busy || !draft.trim()}>
          {busy ? "Checking" : "Use this folder"}
        </Button>
        {status.found && (
          <Button
            onClick={() => {
              setEditing(false);
              setDraft(status.path);
              setProblem(null);
            }}
          >
            Cancel
          </Button>
        )}
        {!status.found && custom && (
          <Button disabled={busy} onClick={() => void apply(api.resetZoteroFolder())}>
            Use the default
          </Button>
        )}
      </div>
      {problem && (
        <p role="alert" className="mt-2 text-ink">
          {problem}
        </p>
      )}
    </form>
  );
}
