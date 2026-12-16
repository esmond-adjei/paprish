"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { judged, SURENESS } from "@/lib/cards";
import type { Judgement } from "@/types/library";

/** How often each level of sureness turned out right, over every paper. */
export function Calibration() {
  const [levels, setLevels] = useState<Judgement[] | null>(null);
  useEffect(() => {
    let alive = true;
    api.judgement().then(
      (l) => alive && setLevels(l),
      () => {},
    );
    return () => {
      alive = false;
    };
  }, []);
  if (!levels?.some((l) => l.asked)) return null;
  const line = judged(levels);
  return (
    <section
      aria-label="How well you judge yourself"
      className="grid w-full gap-3 border-t border-line pt-5 text-left"
    >
      <h3 className="text-ui font-medium text-ink">How well you judge yourself</h3>
      <dl className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-2 text-caption">
        {SURENESS.map(([key, label]) => {
          const l = levels.find((x) => x.sure === key);
          const rate = l?.asked ? l.right / l.asked : null;
          return (
            <div key={key} className="contents">
              <dt className="text-body">{label}</dt>
              <dd aria-hidden className="h-1.5 overflow-hidden rounded-full bg-line">
                <span
                  className="block h-full rounded-full bg-accent"
                  style={{ width: `${(rate ?? 0) * 100}%` }}
                />
              </dd>
              <dd className="text-right text-muted tabular-nums">
                {rate === null ? "None yet" : `${Math.round(rate * 100)}% right of ${l?.asked}`}
              </dd>
            </div>
          );
        })}
      </dl>
      {line && <p className="text-ui text-body">{line}</p>}
    </section>
  );
}
