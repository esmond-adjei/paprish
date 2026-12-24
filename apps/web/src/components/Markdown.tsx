"use client";

import { isValidElement, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { CopyButton } from "@/components/CopyButton";
import { API } from "@/lib/api";
import { isLocalPicture } from "@/lib/pictures";

/** Links an answer's citations are written as; the rest of the href names the source. */
export const CITE_HREF = "#cite-";
/** Links an answer's figures are written as; the rest of the href is the figure id. */
export const FIGURE_HREF = "#figure-";

const textOf = (node: ReactNode): string => {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return "";
};

/** A fenced block: its language, a copy button, and the code as written. */
function CodeBlock({ children }: { children?: ReactNode }) {
  const code = isValidElement<{ className?: string; children?: ReactNode }>(children)
    ? children
    : null;
  const language = /language-([\w+-]+)/.exec(code?.props.className ?? "")?.[1];
  return (
    <div className="md-code group/code">
      <div className="flex min-h-control-sm items-center gap-2 border-b border-line pr-1 pl-3 text-caption text-muted">
        <span className="flex-1 font-mono">{language ?? "text"}</span>
        <CopyButton
          label="Copy code"
          text={() => textOf(code?.props.children).replace(/\n$/, "")}
        />
      </div>
      <pre>{children}</pre>
    </div>
  );
}

/** An answer's markdown, its `#cite-` links drawn by `cite` and `#figure-` links by `figure`. */
export function Markdown({
  text,
  cite,
  figure,
  own = false,
}: {
  text: string;
  cite: (id: string, n: number) => ReactNode;
  figure?: (id: string) => ReactNode;
  /** The reader's own words, so their pictures may come from the web. */
  own?: boolean;
}) {
  const components: Components = {
    a: ({ href, children }) =>
      href?.startsWith(FIGURE_HREF) ? (
        figure ? (
          figure(href.slice(FIGURE_HREF.length))
        ) : (
          children
        )
      ) : href?.startsWith(CITE_HREF) ? (
        cite(href.slice(CITE_HREF.length), Number(textOf(children)))
      ) : (
        <a href={href} target="_blank" rel="noreferrer">
          {children}
        </a>
      ),
    // Notes keep a picture's API path, so they can move with the API.
    img: ({ src, alt }) =>
      own || isLocalPicture(src) ? (
        // biome-ignore lint/performance/noImgElement: the API serves it, at a size only it knows
        <img
          src={typeof src === "string" && src.startsWith("/papers/") ? `${API}${src}` : src}
          alt={alt ?? ""}
          loading="lazy"
        />
      ) : (
        alt
      ),
    pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
    input: ({ type, checked }) =>
      type === "checkbox" ? (
        <input
          type="checkbox"
          checked={Boolean(checked)}
          disabled
          readOnly
          aria-label={checked ? "Done" : "Not done"}
        />
      ) : null,
    table: ({ children }) => (
      <div className="md-table">
        <table>{children}</table>
      </div>
    ),
  };
  return (
    <div className="md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, [remarkMath, { singleDollarTextMath: true }]]}
        rehypePlugins={[
          [rehypeKatex, { throwOnError: false, strict: "ignore" }],
          [rehypeHighlight, { detect: true, ignoreMissing: true }],
        ]}
        components={components}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
