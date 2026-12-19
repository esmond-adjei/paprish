import { ArrowUpRight, type LucideIcon } from "lucide-react";

/** A suggested question, sent as it reads when pressed. */
export function StarterCard({
  icon: Icon,
  text,
  onAsk,
}: {
  icon: LucideIcon;
  text: string;
  onAsk: (question: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onAsk(text)}
      className="group/card flex w-full items-center gap-3 rounded-lg border border-line bg-surface px-3.5 py-2.5 text-left text-ui text-body transition-colors hover:border-line-strong hover:bg-hover hover:text-ink"
    >
      <Icon className="size-4 shrink-0 text-icon" strokeWidth={1.75} aria-hidden />
      <span className="min-w-0 flex-1">{text}</span>
      <ArrowUpRight
        className="size-4 shrink-0 text-icon opacity-0 transition-opacity group-hover/card:opacity-100 group-focus-visible/card:opacity-100"
        strokeWidth={1.75}
        aria-hidden
      />
    </button>
  );
}
