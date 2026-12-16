import { Fragment } from "react";
import { Cite } from "@/components/Cite";
import { MathText } from "@/components/MathText";
import { cleanSection } from "@/lib/describe";
import type { SourceSpan } from "@/types/library";

const MARK = /\s*\[\s*(s\d+(?:\s*[,;]\s*s\d+)*)\s*\]/g;

/** Prose whose sentence ids are drawn as numbered sources; an id with no sentence is left out. */
export function Cited({
  text,
  cites,
  onOpenSource,
}: {
  text: string;
  cites: SourceSpan[];
  onOpenSource?: (spans: SourceSpan[]) => void;
}) {
  // Splitting on a group keeps the ids: every odd piece is a marker.
  const pieces = text.split(MARK);
  const order = cites.flatMap((c) => c.sentence_ids?.[0] ?? []);
  return pieces.map((piece, i) =>
    i % 2 === 0 ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: pieces of one string have no identity beyond their order
      <MathText key={i} text={piece} />
    ) : (
      // biome-ignore lint/suspicious/noArrayIndexKey: pieces of one string have no identity beyond their order
      <Fragment key={i}>
        {piece.split(/\s*[,;]\s*/).map((id) => {
          const n = order.indexOf(id);
          const span = cites[n];
          return span ? (
            <Cite
              key={id}
              cite={n + 1}
              source={{
                sentence_id: id,
                quote: span.quote,
                page: span.page,
                bboxes: span.bboxes ?? [],
              }}
              section={span.section ? cleanSection(span.section) : null}
              onOpen={onOpenSource ? () => onOpenSource([span]) : undefined}
            />
          ) : null;
        })}
      </Fragment>
    ),
  );
}
