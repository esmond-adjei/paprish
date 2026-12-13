import type { ReactNode } from "react";

/** A setting's name on the left and its control on the right. */
export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid min-h-row items-center gap-x-6 gap-y-1 py-1.5 sm:grid-cols-[11rem_1fr]">
      <span className="text-ui text-muted">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
