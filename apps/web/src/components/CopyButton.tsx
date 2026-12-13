"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { IconButton } from "@/components/ui/IconButton";

/** Copies text to the clipboard and says so on the button for a moment. */
export function CopyButton({
  text,
  label = "Copy",
  className = "",
}: {
  text: () => string;
  label?: string;
  className?: string;
}) {
  const [done, setDone] = useState<"copied" | "failed" | null>(null);
  useEffect(() => {
    if (!done) return;
    const t = window.setTimeout(() => setDone(null), 1500);
    return () => window.clearTimeout(t);
  }, [done]);
  const copy = () =>
    navigator.clipboard.writeText(text()).then(
      () => setDone("copied"),
      () => setDone("failed"),
    );
  return (
    <IconButton
      icon={done === "copied" ? Check : Copy}
      size="sm"
      label={done === "copied" ? "Copied" : done === "failed" ? "Could not copy" : label}
      className={className}
      onClick={copy}
    />
  );
}
