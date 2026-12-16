/** Paprish's mark: a page whose claims are joined into a checked graph. Colours follow the theme. */
export function LogoMark({ className = "size-5" }: { className?: string }) {
  return (
    <svg viewBox="400 128 720 720" className={className} aria-hidden>
      <MarkShapes />
    </svg>
  );
}

/** Drawn in the source image's own coordinates, so the paths can be checked against it. */
export function MarkShapes({
  ink = "var(--logo-ink)",
  fold = "var(--logo-fold)",
  lines = "var(--logo-lines)",
  check = "var(--logo-check)",
}: {
  ink?: string;
  fold?: string;
  lines?: string;
  check?: string;
}) {
  return (
    <>
      <path d="M788 150 L1015 377 H822 Q788 377 788 343 Z" fill={fold} />
      <path
        d="M907 790 H525 A83 83 0 0 1 442 707 V254 A83 83 0 0 1 525 171 H788"
        fill="none"
        stroke={ink}
        strokeWidth="48"
      />
      <path d="M772 171 V320 A50 50 0 0 0 822 370 H990" fill="none" stroke={ink} strokeWidth="30" />
      <g fill={lines}>
        <rect x="516" y="315" width="204" height="43" rx="21.5" />
        <rect x="516" y="404" width="234" height="43" rx="21.5" />
        <rect x="516" y="493" width="138" height="43" rx="21.5" />
      </g>
      <g stroke={ink} strokeWidth="30">
        <path d="M742 564 L1020 467 M742 569 L1027 733 M1027 485 V718" />
      </g>
      <g fill={ink}>
        <circle cx="742" cy="567" r="64" />
        <circle cx="1022" cy="485" r="84" />
        <circle cx="1027" cy="718" r="68" />
      </g>
      <path
        d="M982 491 L1008 517 L1064 462"
        fill="none"
        stroke={check}
        strokeWidth="24"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  );
}

/** The mark and the name, with the violet dot over the i that the brand sheet has. */
export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`}>
      <LogoMark className="size-[1.35em]" />
      <span className="font-sans font-semibold tracking-[-0.01em]">
        <span className="sr-only">paprish</span>
        <span aria-hidden className="max-md:hidden">
          papr
          <span className="relative">
            ı
            <span className="absolute top-[0.06em] left-1/2 size-[0.2em] -translate-x-1/2 rounded-full bg-(--logo-fold)" />
          </span>
          sh
        </span>
      </span>
    </span>
  );
}
