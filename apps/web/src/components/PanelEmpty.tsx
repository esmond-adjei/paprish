import type { ReactNode } from "react";

/** What a panel says while it has nothing to show yet. */
export function PanelEmpty({ children }: { children: ReactNode }) {
  return (
    <div className="grid size-full place-items-center px-8 text-center text-[14px] text-muted">
      <p className="max-w-xs">{children}</p>
    </div>
  );
}
