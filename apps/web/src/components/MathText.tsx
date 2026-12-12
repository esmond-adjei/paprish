"use client";

import katex from "katex";
import { useMemo } from "react";
import { splitMath } from "@/lib/math";

/** Prose with LaTeX math typeset by KaTeX; anything KaTeX cannot read shows as written. */
export function MathText({ text }: { text: string }) {
  const pieces = useMemo(
    () =>
      splitMath(text).map((p) =>
        p.math
          ? {
              html: katex.renderToString(p.tex, {
                displayMode: p.display,
                throwOnError: false,
                output: "htmlAndMathml",
                strict: "ignore",
              }),
              display: p.display,
            }
          : p.text,
      ),
    [text],
  );
  if (pieces.length === 1 && typeof pieces[0] === "string") return pieces[0];
  return (
    <>
      {pieces.map((p, i) =>
        typeof p === "string" ? (
          p
        ) : (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: pieces of one string have no identity beyond their order
            key={i}
            className={p.display ? "my-2 block overflow-x-auto" : undefined}
            // biome-ignore lint/security/noDangerouslySetInnerHtml: KaTeX escapes its input and runs with trust off
            dangerouslySetInnerHTML={{ __html: p.html }}
          />
        ),
      )}
    </>
  );
}
