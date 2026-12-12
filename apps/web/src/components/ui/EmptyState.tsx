import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export interface EmptyStateProps {
  icon?: LucideIcon;
  title: string;
  children?: ReactNode;
  /** The one thing to do next, usually a Button. */
  action?: ReactNode;
}

/** What a page or pane shows when it has nothing yet, and how to change that. */
export function EmptyState({ icon: Icon, title, children, action }: EmptyStateProps) {
  return (
    <div className="grid size-full place-items-center px-8 py-12 text-center">
      <div className="grid max-w-sm justify-items-center gap-3">
        {Icon && <Icon className="size-6 text-icon" strokeWidth={1.5} aria-hidden />}
        <h2 className="font-sans text-title font-medium text-ink">{title}</h2>
        {children && <div className="text-ui text-muted">{children}</div>}
        {action && <div className="mt-2">{action}</div>}
      </div>
    </div>
  );
}
