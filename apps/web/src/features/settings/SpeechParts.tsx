"use client";

import { Download, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Progress } from "@/components/ui/Loading";
import { usePoll } from "@/hooks/usePoll";
import { api, explain, explainRetrying } from "@/lib/api";
import { useSpeech } from "@/stores/speech";
import type { SpeechPart } from "@/types/library";

type PartId = SpeechPart["id"];

const ABOUT: Record<PartId, { name: string; text: string }> = {
  voice: { name: "28 voices", text: "Listen to papers, notes and answers in English" },
  dictation: { name: "English", text: "More accurate for English" },
  "dictation-europe": {
    name: "25 European languages",
    text: "Detects the language as you speak",
  },
};

const megabytes = (bytes: number) => `${Math.round(bytes / 1e6)} MB`;

/** The downloads speech needs, kept up to date while one runs. */
export function useSpeechParts() {
  const { data, error, refresh } = usePoll(api.speechParts, (parts) =>
    parts?.some((p) => p.state === "downloading") ? 700 : 30_000,
  );
  const [problem, setProblem] = useState<string | null>(null);
  const ready = data
    ?.filter((p) => p.state === "ready")
    .map((p) => p.id)
    .join();
  const before = useRef(ready);
  useEffect(() => {
    if (ready === before.current) return;
    before.current = ready;
    void useSpeech.getState().refresh();
  }, [ready]);

  const act = async (action: Promise<unknown>) => {
    setProblem(null);
    try {
      await action;
    } catch (e) {
      setProblem(explain(e));
    }
    refresh();
  };
  return {
    parts: data,
    problem: problem ?? (data === null && error ? explainRetrying(error) : null),
    download: (id: PartId) => act(api.downloadSpeech(id)),
    stop: (id: PartId) => act(api.stopSpeech(id)),
    remove: (id: PartId) => act(api.removeSpeech(id)),
  };
}

export type SpeechDownloads = ReturnType<typeof useSpeechParts>;

export function SpeechParts({
  label,
  ids,
  downloads,
}: {
  label: string;
  ids: PartId[];
  downloads: SpeechDownloads;
}) {
  const [removing, setRemoving] = useState<PartId | null>(null);
  const parts = ids.flatMap((id) => downloads.parts?.find((p) => p.id === id) ?? []);
  if (!parts.length) return null;
  return (
    <ul className="mb-2 divide-y divide-line border-y border-line" aria-label={label}>
      {parts.map((part) => {
        const { name, text } = ABOUT[part.id];
        return (
          <li
            key={part.id}
            className="flex min-h-15 flex-wrap items-center gap-x-4 gap-y-2 py-2.5 text-ui"
          >
            {part.state === "downloading" ? (
              <>
                <div className="min-w-48 flex-1">
                  <Progress
                    label={`Downloading ${name}`}
                    stage={`${name}: ${megabytes(part.done)} of ${megabytes(part.size)}`}
                    value={part.done / part.size}
                  />
                </div>
                <IconButton
                  icon={X}
                  label={`Stop downloading ${name}`}
                  onClick={() => void downloads.stop(part.id)}
                />
              </>
            ) : (
              <>
                <span className="grid min-w-48 flex-1 gap-0.5">
                  <span className="text-ink">{name}</span>
                  <span className="text-caption text-muted">{text}</span>
                  {part.error && (
                    <span role="alert" className="text-caption text-danger">
                      {part.error}
                    </span>
                  )}
                </span>
                <span className="text-caption text-muted tabular-nums">{megabytes(part.size)}</span>
                {part.state === "absent" ? (
                  <IconButton
                    icon={Download}
                    label={`${part.done ? "Resume" : "Download"} ${name}`}
                    onClick={() => void downloads.download(part.id)}
                  />
                ) : removing === part.id ? (
                  <span className="flex items-center gap-2">
                    <Button
                      variant="danger"
                      onClick={() => {
                        setRemoving(null);
                        void downloads.remove(part.id);
                      }}
                    >
                      Remove
                    </Button>
                    <Button variant="ghost" onClick={() => setRemoving(null)}>
                      Keep
                    </Button>
                  </span>
                ) : (
                  <IconButton
                    icon={Trash2}
                    label={`Remove ${name}`}
                    danger
                    onClick={() => setRemoving(part.id)}
                  />
                )}
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}
