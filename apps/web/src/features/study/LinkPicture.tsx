import { MathText } from "@/components/MathText";
import { EDGE_LABEL, TYPE_LABEL } from "@/lib/graph";
import { branchKey, branchVar } from "@/lib/palette";
import type { CardEnd, CardLink } from "@/types/library";

function Topic({ end, byline, hidden }: { end: CardEnd; byline?: string; hidden: boolean }) {
  const key = branchKey(end.type);
  if (hidden)
    return (
      <span
        className="grid min-h-11 place-items-center rounded-md border-2 border-dashed px-3 py-2 text-title font-semibold"
        style={{ borderColor: branchVar(key), color: branchVar(key) }}
      >
        <span className="sr-only">The missing {TYPE_LABEL[end.type].toLowerCase()}</span>
        <span aria-hidden>?</span>
      </span>
    );
  return (
    <span
      className="grid min-h-11 place-items-center rounded-md px-3 py-2 text-center text-ui"
      style={{ background: branchVar(key, "fill"), color: "var(--b-on)" }}
    >
      <span>
        <MathText text={end.label} />
        {byline && <span className="block text-caption">{byline}</span>}
      </span>
    </span>
  );
}

/** The two topics as the map draws them, joined by what links them, one left blank until answered. */
export function LinkPicture({
  link,
  bylines,
  shown,
}: {
  link: CardLink;
  bylines: Record<string, string>;
  shown: boolean;
}) {
  return (
    <div className="mx-auto grid w-full max-w-sm justify-items-stretch rounded-md bg-subtle p-4">
      <Topic
        end={link.source}
        byline={bylines[link.source.label]}
        hidden={!shown && link.blank === "source"}
      />
      <span className="mx-auto flex flex-col items-center text-caption text-muted">
        <span aria-hidden className="h-3 w-px bg-line-strong" />
        {EDGE_LABEL[link.relation][0].toLowerCase()}
        <span aria-hidden className="h-3 w-px bg-line-strong" />
        <span
          aria-hidden
          className="-mt-px size-0 border-x-4 border-t-[6px] border-x-transparent border-t-line-strong"
        />
      </span>
      <Topic
        end={link.target}
        byline={bylines[link.target.label]}
        hidden={!shown && link.blank === "target"}
      />
    </div>
  );
}
