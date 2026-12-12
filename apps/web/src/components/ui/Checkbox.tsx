import type { InputHTMLAttributes, ReactNode } from "react";

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  /** Visible label; without one, pass aria-label. */
  children?: ReactNode;
}

/** A native checkbox whose whole label is the target, never smaller than 24 px. */
export function Checkbox({ children, className = "", ...rest }: CheckboxProps) {
  return (
    <label
      className={`inline-flex min-h-control-sm min-w-control-sm cursor-pointer items-center justify-center gap-2 text-ui text-body ${className}`}
    >
      <input type="checkbox" className="size-4 cursor-pointer accent-(--accent)" {...rest} />
      {children}
    </label>
  );
}
