"use client";

import { Check, Mic, Square, X } from "lucide-react";
import { type ReactNode, useId, useRef, useState } from "react";
import { useVoiceInput } from "@/components/Dictate";
import { Markdown } from "@/components/Markdown";
import { MathText } from "@/components/MathText";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { API, api, explain } from "@/lib/api";
import { around, daysBetween, escaped, KIND, matches, SURENESS } from "@/lib/cards";
import { localDay } from "@/lib/reading";
import type { Card, CardFigure, Defence, SourceSpan, Sureness } from "@/types/library";
import { Cited } from "./Cited";
import { LinkPicture } from "./LinkPicture";

const back = (card: Card) => {
  const days = card.memory ? daysBetween(localDay(), card.memory.due) : 0;
  if (days <= 0) return "Due again today.";
  return days === 1 ? "Due again tomorrow." : `Due again in ${days} days.`;
};

const VERDICT: Record<Defence["verdict"], string> = {
  strong: "Convinced",
  fair: "Half convinced",
  weak: "Not convinced",
};

/** One question: answer it, say how sure you are, then see what the paper says. */
export function Question({
  card,
  onAnswer,
  onNext,
  nextLabel = "Next",
  onOpenSource,
  showPaper = false,
  action,
  onSkip,
}: {
  card: Card;
  /** Keeps the answer; resolves with the card as remembered now. */
  onAnswer: (sure: Sureness, correct: boolean) => Promise<Card | null>;
  onNext: () => void;
  nextLabel?: string;
  onOpenSource?: (spans: SourceSpan[]) => void;
  showPaper?: boolean;
  /** A small button beside the kind of question. */
  action?: ReactNode;
  /** Leaves the question for later, keeping nothing. */
  onSkip?: () => void;
}) {
  const [value, setValue] = useState("");
  const [sure, setSure] = useState<Sureness | null>(null);
  const [gaveUp, setGaveUp] = useState(false);
  const [correct, setCorrect] = useState<boolean | null>(null);
  const [defence, setDefence] = useState<Defence | null>(null);
  const [judging, setJudging] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [kept, setKept] = useState<Card | null>(null);
  const next = useRef<HTMLButtonElement>(null);

  const typed = card.kind === "redacted" || card.kind === "term";
  const recalled = card.kind === "own";
  const shown = sure !== null && !judging;
  const right = typed
    ? matches(value, [card.answer, ...(card.accept ?? [])])
    : value === card.answer;

  const settle = (level: Sureness, ok: boolean) => {
    setCorrect(ok);
    void onAnswer(level, ok).then(setKept);
    requestAnimationFrame(() => next.current?.focus({ preventScroll: true }));
  };

  const giveUp = () => {
    setValue("");
    setProblem(null);
    setGaveUp(true);
    setSure("guess");
    settle("guess", false);
  };

  const submit = async (level: Sureness) => {
    setSure(level);
    if (card.kind === "defend") {
      setJudging(true);
      setProblem(null);
      try {
        const said = await api.defend(card.id, value.trim());
        setDefence(said);
        settle(level, said.verdict !== "weak");
      } catch (e) {
        setProblem(explain(e));
      }
      setJudging(false);
    } else if (!recalled && (right || !typed)) settle(level, right);
  };

  const ready = recalled || value.trim() !== "";
  const marking = shown && correct === null;
  const spans = card.spans?.filter((s) => s.bboxes?.length) ?? [];

  return (
    <article className="grid min-w-0 gap-4" data-testid="question" data-kind={card.kind}>
      <header className="grid min-w-0 gap-1">
        {showPaper && card.kind !== "versus" && (
          <p className="fade-end text-caption text-muted">{card.paper.title}</p>
        )}
        <div className="flex items-center justify-between">
          <p className="text-caption font-medium text-accent">{KIND[card.kind]}</p>
          {action}
        </div>
      </header>

      <Pictures card={card} after={false} shown={shown} />
      {card.kind === "redacted" ? (
        <Redacted card={card} value={value} onChange={setValue} shown={shown} right={right} />
      ) : card.kind === "defend" ? (
        <Defend
          card={card}
          value={value}
          onChange={setValue}
          defence={defence}
          locked={sure !== null}
          gaveUp={gaveUp}
        />
      ) : (
        <>
          <Prompt card={card} shown={shown} />
          {card.kind === "link" && card.link && (
            <LinkPicture link={card.link} bylines={card.bylines ?? {}} shown={shown} />
          )}
          {card.choices?.length ? (
            <Choices card={card} value={value} onPick={setValue} shown={shown} />
          ) : typed ? (
            <Typed
              value={value}
              onChange={setValue}
              shown={shown}
              right={right}
              answer={card.answer}
            />
          ) : null}
          {recalled && shown && card.answer && (
            <div className="border-t border-line pt-3 text-reading text-body">
              <Markdown text={card.answer} cite={() => null} />
            </div>
          )}
        </>
      )}

      {problem && (
        <p role="alert" className="text-caption text-danger">
          {problem}
        </p>
      )}

      {sure === null || (card.kind === "defend" && problem) ? (
        <div className="grid gap-3">
          <Sure
            ask={
              recalled
                ? "Say it to yourself. How sure are you?"
                : card.kind === "defend"
                  ? "How convincing is your answer?"
                  : "How sure are you?"
            }
            disabled={!ready}
            onPick={(s) => void submit(s)}
          />
          <div className="-mb-1 flex justify-between">
            <Button variant="ghost" size="sm" className="-ml-2.5 text-muted" onClick={giveUp}>
              I don't know
            </Button>
            {onSkip && (
              <Button variant="ghost" size="sm" className="-mr-2.5 text-muted" onClick={onSkip}>
                Skip
              </Button>
            )}
          </div>
        </div>
      ) : judging ? (
        <p role="status" className="text-ui text-muted">
          Checking your answer.
        </p>
      ) : (
        <footer className="grid gap-3" role="status">
          {correct !== null && (
            <p className="text-ui text-body">
              <span
                className={`font-medium ${correct ? "text-success" : gaveUp ? "text-ink" : "text-danger"}`}
              >
                {defence
                  ? VERDICT[defence.verdict]
                  : correct
                    ? sure === "guess"
                      ? "Lucky guess."
                      : "Right."
                    : sure === "certain"
                      ? "Not right. You were certain, so this question is asked first next time."
                      : gaveUp
                        ? "Answer shown."
                        : "Not this time."}
              </span>{" "}
              {kept && (correct || sure !== "certain") && (
                <span className="text-muted">{back(kept)}</span>
              )}
            </p>
          )}
          {card.why && !recalled && (
            <p className="text-ui text-body">
              <Cited text={card.why} cites={card.cites ?? []} onOpenSource={onOpenSource} />
            </p>
          )}
          <Pictures card={card} after shown />
          {spans.length > 0 && onOpenSource && (
            <button
              type="button"
              className="justify-self-start text-caption text-accent underline-offset-2 hover:underline"
              onClick={() => onOpenSource(spans)}
            >
              Show the source in the paper
            </button>
          )}
          {marking ? (
            <div className="flex gap-2">
              <Button className="flex-1" onClick={() => settle(sure, false)}>
                I missed it
              </Button>
              <Button className="flex-1" variant="primary" onClick={() => settle(sure, true)}>
                I had it
              </Button>
            </div>
          ) : (
            <Button ref={next} className="w-full" variant="primary" onClick={onNext}>
              {nextLabel}
            </Button>
          )}
        </footer>
      )}
    </article>
  );
}

function Sure({
  ask,
  disabled,
  onPick,
}: {
  ask: string;
  disabled: boolean;
  onPick: (s: Sureness) => void;
}) {
  return (
    <fieldset className="grid gap-2" disabled={disabled}>
      <legend className="mb-2 text-caption text-muted">{ask}</legend>
      <div className="grid grid-cols-3 gap-2">
        {SURENESS.map(([key, label], i) => (
          <Button key={key} disabled={disabled} onClick={() => onPick(key)}>
            <span aria-hidden className="flex items-end gap-0.5">
              {[0, 1, 2].map((n) => (
                <span
                  key={n}
                  className={`w-1 rounded-full ${n <= i ? "bg-accent" : "bg-line-strong"}`}
                  style={{ height: 5 + n * 3 }}
                />
              ))}
            </span>
            {label}
          </Button>
        ))}
      </div>
    </fieldset>
  );
}

// The parser often keeps the label at the start of the caption.
const captionOf = (f: CardFigure) =>
  (f.caption ?? "").replace(new RegExp(`^${escaped(f.label)}\\s*[:.]?\\s*`, "i"), "");

function Shot({
  src,
  alt,
  figure,
  captioned,
}: {
  src: string;
  alt: string;
  figure?: CardFigure | null;
  captioned: boolean;
}) {
  return (
    <figure className="grid gap-2">
      {/* biome-ignore lint/performance/noImgElement: drawn by the API, which next/image cannot reach */}
      <img
        src={src}
        alt={alt}
        className="max-h-80 w-full rounded-sm border border-line bg-white object-contain p-2"
      />
      {captioned && figure && (
        <figcaption className="text-caption text-muted">
          {figure.label}. <MathText text={captionOf(figure)} />
        </figcaption>
      )}
    </figure>
  );
}

/** The figures and tables a question names; `after` picks those that wait for the answer. */
export function Pictures({ card, after, shown }: { card: Card; after: boolean; shown: boolean }) {
  return card.pictures
    ?.filter((p) => p.after === after)
    .map(({ figure }) => (
      <Shot
        key={figure.id}
        src={api.figureUrl(card.paper.id, figure.id)}
        alt={`${figure.label} from the paper`}
        figure={figure}
        captioned={shown}
      />
    ));
}

function Prompt({ card, shown }: { card: Card; shown: boolean }) {
  const picture = card.figure
    ? api.figureUrl(card.paper.id, card.figure.id)
    : card.picture && API + card.picture;
  return (
    <div className="grid min-w-0 gap-3">
      {picture && (
        <Shot
          src={picture}
          alt={card.figure ? "A figure from the paper, its caption left out" : "Cut from the paper"}
          figure={card.figure}
          captioned={shown}
        />
      )}
      <h3 className={card.kind === "versus" ? "text-reading text-ink" : "text-title text-ink"}>
        {card.kind === "versus" ? (
          <>
            One of these <span className="font-serif italic">{lower(card.prompt)}</span>. Which?
          </>
        ) : (
          <MathText text={card.prompt} />
        )}
      </h3>
    </div>
  );
}

// An acronym such as "GPUs" keeps its capitals.
const lower = (s: string) => (/^[A-Z][a-z]/.test(s) ? (s[0] ?? "").toLowerCase() + s.slice(1) : s);

/** A sentence with words inked out; typing on the ink fills them in, and the ink lifts off the truth. */
function Redacted({
  card,
  value,
  onChange,
  shown,
  right,
}: {
  card: Card;
  value: string;
  onChange: (v: string) => void;
  shown: boolean;
  right: boolean;
}) {
  const [before, after] = around(card.passage ?? "", card.answer);
  return (
    <blockquote className="font-serif text-title leading-relaxed text-ink">
      <MathText text={before} />
      {shown ? (
        <span className="relative inline-block">
          <span className={`font-semibold ${right ? "text-success" : "text-ink"}`}>
            <MathText text={card.answer} />
          </span>
          <span aria-hidden className="ink-lift absolute -inset-x-1 inset-y-0 rounded-xs bg-ink" />
        </span>
      ) : (
        <input
          aria-label="The words under the ink"
          autoComplete="off"
          spellCheck={false}
          placeholder="?"
          className="inline-block h-[1.35em] max-w-full rounded-xs bg-ink px-1.5 text-center align-baseline text-page caret-page outline-none placeholder:text-page/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          style={{ width: `${Math.min(28, Math.max(5, card.answer.length + 2))}ch` }}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      <MathText text={after} />
      {shown && !right && value && (
        <span className="mt-2 block font-sans text-ui text-muted">
          You wrote <s className="decoration-danger">{value}</s>
        </span>
      )}
    </blockquote>
  );
}

function Typed({
  value,
  onChange,
  shown,
  right,
  answer,
}: {
  value: string;
  onChange: (v: string) => void;
  shown: boolean;
  right: boolean;
  answer: string;
}) {
  if (shown)
    return (
      <p className="text-title">
        <span className={`font-semibold ${right ? "text-success" : "text-ink"}`}>
          <MathText text={answer} />
        </span>
        {!right && value && (
          <span className="ml-3 text-ui text-muted">
            You wrote <s className="decoration-danger">{value}</s>
          </span>
        )}
      </p>
    );
  return (
    <input
      aria-label="Your answer"
      autoComplete="off"
      spellCheck={false}
      placeholder="Type the term"
      className="h-control-lg w-full rounded-sm border border-edge bg-surface px-3 text-reading text-ink outline-none placeholder:text-muted focus:border-accent"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

function Choices({
  card,
  value,
  onPick,
  shown,
}: {
  card: Card;
  value: string;
  onPick: (v: string) => void;
  shown: boolean;
}) {
  const name = useId();
  const quoted = card.kind === "forgery";
  return (
    <fieldset className="grid gap-2">
      <legend className="sr-only">{card.prompt}</legend>
      {card.choices?.map((c) => {
        const right = c === card.answer;
        const mine = c === value;
        const forged = quoted && shown && right;
        const tone = !shown
          ? "border-line-strong cursor-pointer hover:bg-hover has-checked:border-accent has-checked:bg-accent-pale has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent"
          : right
            ? "border-success bg-success-pale"
            : mine
              ? "border-danger"
              : "border-line";
        return (
          <label
            key={c}
            className={`relative flex min-w-0 items-start gap-3 rounded-md border px-3 py-2.5 transition-colors duration-150 ${tone}`}
          >
            <input
              type="radio"
              name={name}
              className="sr-only"
              checked={mine}
              disabled={shown}
              onChange={() => onPick(c)}
            />
            <span
              className={`min-w-0 flex-1 ${quoted ? "font-serif text-reading" : "text-ui"} ${shown && !right && !mine ? "text-muted" : "text-ink"}`}
            >
              {forged && card.forgery ? (
                <Altered text={c} was={card.forgery.was} now={card.forgery.now} />
              ) : (
                <MathText text={c} />
              )}
              {card.bylines?.[c] && (
                <span className="mt-0.5 block text-caption text-muted">{card.bylines[c]}</span>
              )}
            </span>
            {forged ? (
              <span
                aria-hidden
                className="stamp absolute -top-2.5 right-3 rounded-xs border-2 border-danger bg-surface px-1.5 text-caption font-bold tracking-widest text-danger"
              >
                FORGED
              </span>
            ) : (
              shown &&
              (right ? (
                <Check aria-label="The right one" className="mt-0.5 size-4 shrink-0 text-success" />
              ) : mine ? (
                <X aria-label="Your choice" className="mt-0.5 size-4 shrink-0 text-danger" />
              ) : null)
            )}
          </label>
        );
      })}
    </fieldset>
  );
}

/** The forged sentence, its false words struck out beside the paper's own. */
function Altered({ text, was, now }: { text: string; was: string; now: string }) {
  const [before, after] = around(text, now);
  return (
    <>
      <MathText text={before} />
      <del className="text-danger decoration-danger">{now}</del>{" "}
      <ins className="font-semibold text-success no-underline">{was}</ins>
      <MathText text={after} />
    </>
  );
}

/** A doubting reviewer, answered in the reader's own words by typing or speaking. */
function Defend({
  card,
  value,
  onChange,
  defence,
  locked,
  gaveUp,
}: {
  card: Card;
  value: string;
  onChange: (v: string) => void;
  defence: Defence | null;
  locked: boolean;
  gaveUp: boolean;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  const voice = useVoiceInput({
    value,
    onChange,
    focus: () => box.current?.focus(),
    busy: false,
  });
  const hearing = voice.status !== "idle";
  return (
    <div className="grid gap-4">
      <Said by="Reviewer 2">
        <MathText text={card.prompt} />
      </Said>
      {gaveUp ? null : locked ? (
        <p className="ml-auto max-w-[85%] rounded-md border border-line bg-surface px-3 py-2 text-ui whitespace-pre-wrap text-ink">
          {value}
        </p>
      ) : (
        <div className="relative">
          <textarea
            ref={box}
            aria-label="Your defence"
            placeholder={voice.ready ? "Type or say your answer" : "Your answer"}
            className="block h-28 w-full resize-none rounded-md border border-edge bg-surface p-3 pr-11 text-ui text-ink outline-none placeholder:text-muted focus:border-accent"
            maxLength={6000}
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
          {voice.ready && (
            <IconButton
              icon={hearing ? Square : Mic}
              label={hearing ? "Stop dictating" : "Say your answer"}
              pressed={hearing}
              size="sm"
              className="absolute right-2 bottom-2"
              onClick={voice.dictate}
            />
          )}
        </div>
      )}
      {defence && (
        <Said by="Reviewer 2">
          <MathText text={defence.reply} />
        </Said>
      )}
      {(defence || gaveUp) && (
        <ul className="grid gap-1.5" aria-label="Points from the paper">
          {card.points?.map((p, i) => (
            <li key={p} className="flex items-start gap-2 text-ui text-body">
              {!defence ? (
                <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-accent" />
              ) : defence.covered[i] ? (
                <Check aria-label="You said" className="mt-0.5 size-4 shrink-0 text-success" />
              ) : (
                <X aria-label="You left out" className="mt-0.5 size-4 shrink-0 text-muted" />
              )}
              <span>
                <MathText text={p} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const Said = ({ by, children }: { by: string; children: ReactNode }) => (
  <figure className="max-w-[92%] border-l-2 border-accent pl-3">
    <figcaption className="text-caption text-muted">{by}</figcaption>
    <blockquote className="font-serif text-title text-ink">{children}</blockquote>
  </figure>
);
