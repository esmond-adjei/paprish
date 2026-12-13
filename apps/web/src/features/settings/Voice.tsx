"use client";

import { Play, Square } from "lucide-react";
import { useEffect, useState } from "react";
import { getHealth, type Health } from "whisper-live-client";
import { Checkbox } from "@/components/ui/Checkbox";
import { IconButton } from "@/components/ui/IconButton";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { PAUSES, QUIETS, SPEECH_URL, SPEEDS, useVoice } from "@/stores/voice";
import { Row } from "./parts";

// Kokoro names a voice by accent, sex and name: "bf_emma" is a British woman, Emma.
const ACCENTS: Record<string, string> = { a: "American English", b: "British English" };

const nameOf = (id: string) => {
  const name = id.slice(3).replace(/^\w/, (c) => c.toUpperCase());
  return `${name}, ${id[1] === "m" ? "male" : "female"}`;
};

const seconds = (ms: number) => `${ms / 1000} s`;

export function VoiceSettings() {
  const voice = useVoice();
  const [health, setHealth] = useState<Health | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    getHealth(SPEECH_URL)
      .then((h) => alive && setHealth(h))
      .catch(() => alive && setHealth(null));
    return () => {
      alive = false;
    };
  }, []);

  const speech = health?.speech;
  const voices = (speech?.voices ?? []).filter((v) => v[0] && v[0] in ACCENTS);
  const chosen = voice.voice ?? speech?.voice ?? "";
  const hearing = voice.reading?.startsWith("sample:") ?? false;

  return (
    <div className="grid gap-8">
      {health === null && (
        <p role="status" className="rounded-md bg-surface px-4 py-3 text-ui text-body">
          The speech service is not running. Start it with <code>make serve</code> in whisper-live.
        </p>
      )}

      <section aria-labelledby="voice-reading" className="grid gap-1">
        <h2 id="voice-reading" className="eyebrow mb-1">
          Reading aloud
        </h2>
        <Row label="Voice">
          <div className="flex items-center gap-1">
            <select
              aria-label="Voice"
              disabled={!speech?.ready}
              className="h-control min-w-52 rounded-sm border border-edge bg-page px-2 text-ui text-ink disabled:opacity-50"
              value={chosen}
              onChange={(e) => voice.setVoice(e.target.value || null)}
            >
              {Object.entries(ACCENTS).map(([key, accent]) => (
                <optgroup key={key} label={accent}>
                  {voices
                    .filter((v) => v.startsWith(key))
                    .map((v) => (
                      <option key={v} value={v}>
                        {nameOf(v)}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
            <IconButton
              icon={hearing ? Square : Play}
              label={hearing ? "Stop the sample" : "Hear this voice"}
              disabled={!speech?.ready || !chosen}
              onClick={() => (hearing ? voice.stop() : voice.sample(chosen))}
            />
          </div>
        </Row>
        <Row label="Speed">
          <SegmentedControl
            label="Reading speed"
            size="sm"
            options={SPEEDS.map((s) => ({ value: String(s), label: `${s}x` }))}
            value={String(voice.speed)}
            onChange={(s) => voice.setSpeed(Number(s))}
          />
        </Row>
        <Row label="Answers">
          <Checkbox
            checked={voice.speakSpoken}
            onChange={(e) => voice.setSpeakSpoken(e.target.checked)}
          >
            Read aloud when asked by voice
          </Checkbox>
        </Row>
      </section>

      <section aria-labelledby="voice-listening" className="grid gap-1">
        <h2 id="voice-listening" className="eyebrow mb-1">
          Listening
        </h2>
        <Row label="Send after a pause of">
          <SegmentedControl
            label="Pause that sends a hands-free question"
            size="sm"
            options={PAUSES.map((ms) => ({ value: String(ms), label: seconds(ms) }))}
            value={String(voice.pauseMs)}
            onChange={(ms) => voice.setPause(Number(ms))}
          />
        </Row>
        <Row label="Stop after silence of">
          <SegmentedControl
            label="Silence that ends hands-free talk"
            size="sm"
            options={QUIETS.map((ms) => ({ value: String(ms), label: seconds(ms) }))}
            value={String(voice.quietMs)}
            onChange={(ms) => voice.setQuiet(Number(ms))}
          />
        </Row>
        <Row label="Sounds">
          <Checkbox checked={voice.cues} onChange={(e) => voice.setCues(e.target.checked)}>
            Chime when the microphone opens and closes
          </Checkbox>
        </Row>
      </section>
    </div>
  );
}
