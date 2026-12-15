import { createLucideIcon, type LucideIcon, type LucideProps } from "lucide-react";
import { branchTint } from "@/lib/palette";

const SOLID = { fill: "currentColor", stroke: "none", fillRule: "evenodd" } as const;

/** These keep their own colour and draw a little larger than their box, so rows still line up. */
const tinted = (color: string, Icon: LucideIcon) =>
  (({ style, ...props }: LucideProps) => (
    <Icon style={{ color, scale: 1.25, ...style }} {...props} />
  )) as unknown as LucideIcon;

/** One page that is a speech bubble. */
export const PaperChat = tinted(
  "var(--accent)",
  createLucideIcon("paper-chat", [
    [
      "path",
      {
        d: "M7 2h4.75a.75.75 0 0 1 .75.75v4A3.25 3.25 0 0 0 15.75 10h4a.75.75 0 0 1 .75.75v4.75A3.5 3.5 0 0 1 17 19h-5.3l-4.2 3.3A.95.95 0 0 1 6 21.5v-2.65A3.5 3.5 0 0 1 3.5 15.5v-10A3.5 3.5 0 0 1 7 2ZM7.875 11h8.25a0.875 0.875 0 0 1 0.875 0.875v0a0.875 0.875 0 0 1-0.875 0.875h-8.25a0.875 0.875 0 0 1-0.875-0.875v-0a0.875 0.875 0 0 1 0.875-0.875ZM7.875 14.25h4.25a0.875 0.875 0 0 1 0.875 0.875v0a0.875 0.875 0 0 1-0.875 0.875h-4.25a0.875 0.875 0 0 1-0.875-0.875v-0a0.875 0.875 0 0 1 0.875-0.875Z",
        ...SOLID,
        key: "bubble",
      },
    ],
    [
      "path",
      {
        d: "M14.5 2.7c0-.6.7-.9 1.15-.45l4.6 4.6c.45.45.15 1.15-.45 1.15h-4.05A1.25 1.25 0 0 1 14.5 6.75Z",
        ...SOLID,
        opacity: ".45",
        key: "fold",
      },
    ],
  ]),
);

/** A stack of papers that speaks as one. */
export const LibraryChat = tinted(
  "var(--accent)",
  createLucideIcon("library-chat", [
    [
      "path",
      {
        d: "M5.5 8h13A3.5 3.5 0 0 1 22 11.5v4a3.5 3.5 0 0 1-3.5 3.5h-6.8l-4.2 3.3A.95.95 0 0 1 6 21.5V19h-.5A3.5 3.5 0 0 1 2 15.5v-4A3.5 3.5 0 0 1 5.5 8ZM6.875 11h10.25a0.875 0.875 0 0 1 0.875 0.875v0a0.875 0.875 0 0 1-0.875 0.875h-10.25a0.875 0.875 0 0 1-0.875-0.875v-0a0.875 0.875 0 0 1 0.875-0.875ZM6.875 14.25h5.25a0.875 0.875 0 0 1 0.875 0.875v0a0.875 0.875 0 0 1-0.875 0.875h-5.25a0.875 0.875 0 0 1-0.875-0.875v-0a0.875 0.875 0 0 1 0.875-0.875Z",
        ...SOLID,
        key: "bubble",
      },
    ],
    [
      "path",
      {
        d: "M5.2 4.6h13.6a0.95 0.95 0 0 1 0.95 0.95v0a0.95 0.95 0 0 1-0.95 0.95h-13.6a0.95 0.95 0 0 1-0.95-0.95v-0a0.95 0.95 0 0 1 0.95-0.95Z",
        ...SOLID,
        opacity: ".65",
        key: "second",
      },
    ],
    [
      "path",
      {
        d: "M7.45 1.25h9.1a0.95 0.95 0 0 1 0.95 0.95v0a0.95 0.95 0 0 1-0.95 0.95h-9.1a0.95 0.95 0 0 1-0.95-0.95v-0a0.95 0.95 0 0 1 0.95-0.95Z",
        ...SOLID,
        opacity: ".4",
        key: "third",
      },
    ],
  ]),
);

/** A topic branching into others. */
export const MapWindow = tinted(
  branchTint("claim"),
  createLucideIcon("map-window", [
    [
      "path",
      {
        d: "M4 7.5h4.5a3 3 0 0 1 3 3v3a3 3 0 0 1-3 3h-4.5a3 3 0 0 1-3-3v-3a3 3 0 0 1 3-3ZM4.625 11.12h3.25a0.875 0.875 0 0 1 0.875 0.875v0a0.875 0.875 0 0 1-0.875 0.875h-3.25a0.875 0.875 0 0 1-0.875-0.875v-0a0.875 0.875 0 0 1 0.875-0.875Z",
        ...SOLID,
        key: "0",
      },
    ],
    [
      "path",
      {
        d: "M14.5 5.5h-.2a1.8 1.8 0 0 0-1.8 1.8M14.5 18.5h-.2a1.8 1.8 0 0 1-1.8-1.8M13.6 12h.9",
        strokeWidth: 1.9,
        opacity: ".45",
        key: "1",
      },
    ],
    [
      "path",
      {
        d: "M18.25 2.75h2.75a2 2 0 0 1 2 2v1.5a2 2 0 0 1-2 2h-2.75a2 2 0 0 1-2-2v-1.5a2 2 0 0 1 2-2ZM18.25 9.25h2.75a2 2 0 0 1 2 2v1.5a2 2 0 0 1-2 2h-2.75a2 2 0 0 1-2-2v-1.5a2 2 0 0 1 2-2ZM18.25 15.75h2.75a2 2 0 0 1 2 2v1.5a2 2 0 0 1-2 2h-2.75a2 2 0 0 1-2-2v-1.5a2 2 0 0 1 2-2Z",
        ...SOLID,
        opacity: ".6",
        key: "2",
      },
    ],
  ]),
);

/** The page itself: the paper chat's page before it speaks. */
export const PdfWindow = tinted(
  branchTint("limitation"),
  createLucideIcon("pdf-window", [
    [
      "path",
      {
        d: "M7 2h4.75a.75.75 0 0 1 .75.75v4A3.25 3.25 0 0 0 15.75 10h4a.75.75 0 0 1 .75.75v7.75A3.5 3.5 0 0 1 17 22H7a3.5 3.5 0 0 1-3.5-3.5v-13A3.5 3.5 0 0 1 7 2ZM7.875 12.75h8.25a0.875 0.875 0 0 1 0.875 0.875v0a0.875 0.875 0 0 1-0.875 0.875h-8.25a0.875 0.875 0 0 1-0.875-0.875v-0a0.875 0.875 0 0 1 0.875-0.875ZM7.875 16.25h4.25a0.875 0.875 0 0 1 0.875 0.875v0a0.875 0.875 0 0 1-0.875 0.875h-4.25a0.875 0.875 0 0 1-0.875-0.875v-0a0.875 0.875 0 0 1 0.875-0.875Z",
        ...SOLID,
        key: "0",
      },
    ],
    [
      "path",
      {
        d: "M14.5 2.7c0-.6.7-.9 1.15-.45l4.6 4.6c.45.45.15 1.15-.45 1.15h-4.05A1.25 1.25 0 0 1 14.5 6.75Z",
        ...SOLID,
        opacity: ".45",
        key: "1",
      },
    ],
  ]),
);

/** A topic with its card let down. */
export const DetailsWindow = tinted(
  branchTint("question"),
  createLucideIcon("details-window", [
    [
      "path",
      {
        d: "M8.25 1.75h7.5a3.25 3.25 0 0 1 3.25 3.25v0a3.25 3.25 0 0 1-3.25 3.25h-7.5a3.25 3.25 0 0 1-3.25-3.25v-0a3.25 3.25 0 0 1 3.25-3.25Z",
        ...SOLID,
        key: "0",
      },
    ],
    [
      "path",
      {
        d: "M5.5 11h4.6l1.35-1.35a.8.8 0 0 1 1.1 0L13.9 11h4.6a3 3 0 0 1 3 3v5.25a3 3 0 0 1-3 3h-13a3 3 0 0 1-3-3V14a3 3 0 0 1 3-3ZM6.875 14h10.25a0.875 0.875 0 0 1 0.875 0.875v0a0.875 0.875 0 0 1-0.875 0.875h-10.25a0.875 0.875 0 0 1-0.875-0.875v-0a0.875 0.875 0 0 1 0.875-0.875ZM6.875 17.5h5.25a0.875 0.875 0 0 1 0.875 0.875v0a0.875 0.875 0 0 1-0.875 0.875h-5.25a0.875 0.875 0 0 1-0.875-0.875v-0a0.875 0.875 0 0 1 0.875-0.875Z",
        ...SOLID,
        opacity: ".5",
        key: "1",
      },
    ],
  ]),
);

/** A heading and what hangs from it. */
export const OutlineWindow = tinted(
  branchTint("result"),
  createLucideIcon("outline-window", [
    [
      "path",
      {
        d: "M4.25 2.5h10.5a2.25 2.25 0 0 1 2.25 2.25v0.5a2.25 2.25 0 0 1-2.25 2.25h-10.5a2.25 2.25 0 0 1-2.25-2.25v-0.5a2.25 2.25 0 0 1 2.25-2.25Z",
        ...SOLID,
        key: "0",
      },
    ],
    [
      "path",
      {
        d: "M4.75 9.5v7.25a2 2 0 0 0 2 2H8M4.75 12.5H8",
        strokeWidth: 1.9,
        opacity: ".45",
        key: "1",
      },
    ],
    [
      "path",
      {
        d: "M11.75 10h8a2.25 2.25 0 0 1 2.25 2.25v0.5a2.25 2.25 0 0 1-2.25 2.25h-8a2.25 2.25 0 0 1-2.25-2.25v-0.5a2.25 2.25 0 0 1 2.25-2.25ZM11.75 16.75h4.5a2.25 2.25 0 0 1 2.25 2.25v0.5a2.25 2.25 0 0 1-2.25 2.25h-4.5a2.25 2.25 0 0 1-2.25-2.25v-0.5a2.25 2.25 0 0 1 2.25-2.25Z",
        ...SOLID,
        opacity: ".65",
        key: "2",
      },
    ],
  ]),
);

/** A page being written on. */
export const NotesWindow = tinted(
  branchTint("method"),
  createLucideIcon("notes-window", [
    [
      "path",
      {
        d: "M6 2h8.5a3.5 3.5 0 0 1 3.5 3.5v13a3.5 3.5 0 0 1-3.5 3.5h-8.5a3.5 3.5 0 0 1-3.5-3.5v-13a3.5 3.5 0 0 1 3.5-3.5ZM6.875 6.25h6.25a0.875 0.875 0 0 1 0.875 0.875v0a0.875 0.875 0 0 1-0.875 0.875h-6.25a0.875 0.875 0 0 1-0.875-0.875v-0a0.875 0.875 0 0 1 0.875-0.875ZM6.875 9.75h2.75a0.875 0.875 0 0 1 0.875 0.875v0a0.875 0.875 0 0 1-0.875 0.875h-2.75a0.875 0.875 0 0 1-0.875-0.875v-0a0.875 0.875 0 0 1 0.875-0.875Z",
        ...SOLID,
        opacity: ".5",
        key: "0",
      },
    ],
    [
      "path",
      {
        d: "M-2.3-8.2A1.8 1.8 0 0 1-.5-10H.5a1.8 1.8 0 0 1 1.8 1.8V4.6L.6 8.4a.65.65 0 0 1-1.2 0L-2.3 4.6Z",
        ...SOLID,
        transform: "translate(15.9 11.6) rotate(42)",
        key: "1",
      },
    ],
  ]),
);

/** Two cards fanned out, one showing its word. */
export const CardsWindow = tinted(
  branchTint("definition"),
  createLucideIcon("cards-window", [
    [
      "path",
      {
        d: "M5.95 4h2.3a2.75 2.75 0 0 1 2.75 2.75v10a2.75 2.75 0 0 1-2.75 2.75h-2.3a2.75 2.75 0 0 1-2.75-2.75v-10a2.75 2.75 0 0 1 2.75-2.75Z",
        ...SOLID,
        transform: "rotate(-14 9 12)",
        opacity: ".45",
        key: "0",
      },
    ],
    [
      "path",
      {
        d: "M11.15 4.6h6.5a2.75 2.75 0 0 1 2.75 2.75v10.5a2.75 2.75 0 0 1-2.75 2.75h-6.5a2.75 2.75 0 0 1-2.75-2.75v-10.5a2.75 2.75 0 0 1 2.75-2.75ZM12.28 11.75h4.25a0.875 0.875 0 0 1 0.875 0.875v0a0.875 0.875 0 0 1-0.875 0.875h-4.25a0.875 0.875 0 0 1-0.875-0.875v-0a0.875 0.875 0 0 1 0.875-0.875Z",
        ...SOLID,
        transform: "rotate(8 14.4 12.6)",
        key: "1",
      },
    ],
  ]),
);
