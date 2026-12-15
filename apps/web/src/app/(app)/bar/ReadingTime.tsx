"use client";

import { Clock } from "lucide-react";
import { useState } from "react";
import { api } from "@/lib/api";
import { localDay, minutes, paceOf, sum } from "@/lib/reading";
import { useReading } from "@/stores/reading";
import { BarPopover, Facts, ICON } from "./parts";
import { Thoughts } from "./Thoughts";
import type { Place } from "./usePlace";

const DAY_NAME = new Intl.DateTimeFormat(undefined, { weekday: "narrow" });
const DAY_LONG = new Intl.DateTimeFormat(undefined, { weekday: "long" });

const lastWeek = () =>
  Array.from({ length: 7 }, (_, i) => {
    const day = new Date();
    day.setHours(12, 0, 0, 0);
    day.setDate(day.getDate() - 6 + i);
    return day;
  });

function Week({ seconds }: { seconds: Record<string, number> }) {
  const days = lastWeek();
  const most = Math.max(60, ...Object.values(seconds));
  return (
    <ul aria-label="The last seven days" className="mt-3 grid grid-cols-7 gap-1.5">
      {days.map((day, i) => {
        const spent = seconds[localDay(day)] ?? 0;
        return (
          <li key={localDay(day)} className="grid gap-1 text-center text-caption text-muted">
            <span className="sr-only">
              {DAY_LONG.format(day)}: {spent ? minutes(spent) : "no reading"}
            </span>
            <span aria-hidden className="flex h-10 items-end">
              <span
                title={spent ? minutes(spent) : "No reading"}
                className={`w-full rounded-xs ${i === 6 ? "bg-accent" : "bg-line-strong"}`}
                style={{ height: `${Math.max(4, (spent / most) * 100)}%` }}
              />
            </span>
            <span aria-hidden className={i === 6 ? "text-ink" : ""}>
              {DAY_NAME.format(day)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Time read today and how much is left, with the paper's and the week's totals above. */
export function ReadingTime({ paperId, place }: { paperId: string; place: Place }) {
  const seconds = useReading((s) => s.byPaper[paperId]?.today ?? 0);
  const counting = useReading((s) => s.counting === paperId);
  const [week, setWeek] = useState<Record<string, number>>({});
  const pace = paceOf(place.pages);
  const togo = place.end - place.page;
  const left = pace && togo > 0 ? minutes(pace * togo) : null;
  const today = minutes(seconds);

  const loadWeek = async () => {
    await useReading.getState().flush();
    const since = lastWeek()[0];
    if (!since) return;
    const days = await api.readingDays(localDay(since)).catch(() => []);
    setWeek(Object.fromEntries(days.map((d) => [d.day, d.seconds])));
  };

  return (
    <BarPopover
      label="Reading time"
      onOpen={() => void loadWeek()}
      button={
        <>
          <Clock
            className={`${ICON} transition-opacity duration-500 ${counting ? "" : "opacity-50"}`}
            strokeWidth={1.75}
            aria-hidden
          />
          <span className="tabular-nums">{today}</span>
          {left && <span className="tabular-nums @max-[860px]:hidden">· ~{left} left</span>}
        </>
      }
    >
      <Facts
        rows={[
          ["This paper today", today],
          ["This paper in all", minutes(sum(place.pages))],
          ["Your pace here", pace ? `${minutes(pace)} a page` : null],
          ["Left to read", left ? `about ${left}` : null],
          ["All papers, 7 days", minutes(Object.values(week).reduce((a, b) => a + b, 0))],
        ]}
      />
      <Week seconds={week} />
      <Thoughts paperId={paperId} />
    </BarPopover>
  );
}
