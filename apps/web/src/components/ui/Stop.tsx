import { type LucideIcon, type LucideProps, Square } from "lucide-react";

/** A filled square, the stop sign for anything running: the accent in light themes, the text colour in dark ones. */
export const Stop = (({ style, ...props }: LucideProps) => (
  <Square fill="currentColor" style={{ color: "var(--stop)", ...style }} {...props} />
)) as unknown as LucideIcon;
