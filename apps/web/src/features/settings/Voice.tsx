"use client";

import { Checkbox } from "@/components/ui/Checkbox";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { BUILT_IN, useSpeechHealth } from "@/stores/speech";
import { PAUSES, QUIETS, SPEEDS, useVoice } from "@/stores/voice";
import { Row } from "./parts";
import { SpeechParts, useSpeechParts } from "./SpeechParts";
import { ACCENTS, VoicePicker } from "./VoicePicker";

const seconds = (ms: number) => `${ms / 1000} s`;
const names = new Intl.DisplayNames(["en"], { type: "language" });
const nameOf = (code: string) => names.of(code) ?? code;
/** Offered when the speech model takes any language. */
const COMMON = [
  "ar",
  "de",
  "en",
  "es",
  "fr",
  "hi",
  "it",
  "ja",
  "ko",
  "nl",
  "pl",
  "pt",
  "ru",
  "sv",
  "tr",
  "uk",
  "zh",
];

export function VoiceSettings() {
  const voice = useVoice();
  const health = useSpeechHealth();
  const downloads = useSpeechParts();

  const speech = health?.speech;
  const voices = (speech?.voices ?? []).filter((v) => v[0] && v[0] in ACCENTS);
  const chosen = voice.voice ?? speech?.voice ?? "";
  const languages = health?.languages ?? null;
  // A saved choice the server no longer hears falls back to detecting, as dictation itself would refuse it.
  const heard =
    voice.language && (!languages || languages.includes(voice.language)) ? voice.language : "";
  // Choices wait for the download they are about.
  const canSpeak = !BUILT_IN || Boolean(speech?.ready);
  const canHear = !BUILT_IN || Boolean(health?.ready);
  const playing = voice.reading?.startsWith("sample:") ? voice.reading.slice(7) : null;

  return (
    <div className="grid gap-8">
      {BUILT_IN ? (
        <p className="max-w-prose text-ui text-muted">
          Listen to papers, and dictate instead of typing. Each needs a download. Speech is
          processed on your computer, and recordings are never sent anywhere.
        </p>
      ) : (
        health === null && (
          <p role="status" className="rounded-md bg-surface px-4 py-3 text-ui text-body">
            The speech service set in <code>NEXT_PUBLIC_SPEECH_URL</code> isn't running.{" "}
          </p>
        )
      )}

      <section aria-labelledby="voice-reading" className="grid gap-1">
        <h2 id="voice-reading" className="eyebrow mb-1">
          Reading aloud
        </h2>
        {BUILT_IN && <SpeechParts label="Voice downloads" ids={["voice"]} downloads={downloads} />}
        {canSpeak && (
          <>
            <Row label="Voice">
              <VoicePicker
                voices={voices}
                value={chosen}
                playing={playing}
                disabled={!speech?.ready}
                onChange={(v) => voice.setVoice(v)}
                onHear={voice.sample}
                onStop={voice.stop}
              />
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
          </>
        )}
      </section>

      <section aria-labelledby="voice-listening" className="grid gap-1">
        <h2 id="voice-listening" className="eyebrow mb-1">
          Dictation
        </h2>
        {BUILT_IN && (
          <SpeechParts
            label="Dictation downloads"
            ids={["dictation", "dictation-europe"]}
            downloads={downloads}
          />
        )}
        {canHear && (
          <>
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
            <Row label="Language">
              <select
                aria-label="Dictation language"
                className="h-control w-56 rounded-sm border border-line-strong bg-surface px-2 text-ui text-ink disabled:opacity-60"
                value={heard}
                disabled={!health || languages?.length === 1}
                onChange={(e) => voice.setLanguage(e.target.value || null)}
              >
                {languages?.length === 1 ? (
                  <option value="">{nameOf(languages[0] ?? "en")}</option>
                ) : (
                  <>
                    <option value="">Tell from the speech</option>
                    {(languages ?? COMMON).map((code) => (
                      <option key={code} value={code}>
                        {nameOf(code)}
                      </option>
                    ))}
                  </>
                )}
              </select>
            </Row>
            <Row label="Sounds">
              <Checkbox checked={voice.cues} onChange={(e) => voice.setCues(e.target.checked)}>
                Chime when the microphone opens and closes
              </Checkbox>
            </Row>
          </>
        )}
      </section>
    </div>
  );
}
