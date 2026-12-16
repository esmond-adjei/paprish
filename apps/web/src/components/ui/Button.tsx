import { Loader2, type LucideIcon } from "lucide-react";
import type { ButtonHTMLAttributes, Ref } from "react";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

const VARIANT: Record<ButtonVariant, string> = {
  primary: "bg-accent text-on-accent hover:bg-accent-hover",
  secondary: "border border-line-strong bg-surface text-ink hover:bg-hover active:bg-pressed",
  ghost: "text-body hover:bg-hover hover:text-ink active:bg-pressed",
  danger: "border border-line-strong bg-surface text-danger hover:bg-danger-pale",
};

const SIZE: Record<ButtonSize, string> = {
  sm: "h-control-sm gap-1.5 px-2.5 text-caption",
  md: "h-control gap-2 px-3 text-ui",
  lg: "h-control-lg gap-2 px-4 text-ui",
};

/** Classes for anything that should look like a button, such as a link. */
export const buttonClass = (variant: ButtonVariant = "secondary", size: ButtonSize = "md") =>
  `inline-flex shrink-0 items-center justify-center rounded-sm whitespace-nowrap no-underline select-none disabled:pointer-events-none disabled:opacity-50 ${VARIANT[variant]} ${SIZE[size]}`;

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: LucideIcon;
  ref?: Ref<HTMLButtonElement>;
  /** Shows a spinner and blocks clicks while an action runs. */
  loading?: boolean;
}

export function Button({
  variant = "secondary",
  size = "md",
  icon: Icon,
  loading = false,
  disabled,
  className = "",
  type = "button",
  children,
  ...rest
}: ButtonProps) {
  const Lead = loading ? Loader2 : Icon;
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`${buttonClass(variant, size)} ${className}`}
      {...rest}
    >
      {Lead && (
        <Lead
          className={`${size === "sm" ? "size-3.5" : "size-4"} ${loading ? "animate-spin" : ""}`}
          strokeWidth={1.75}
          aria-hidden
        />
      )}
      {children}
    </button>
  );
}
