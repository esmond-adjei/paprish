import type { ReactNode } from "react";

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-5 items-center border border-line px-1 font-mono text-caption leading-none text-muted">
      {children}
    </kbd>
  );
}
