"use client";

import { type ReactNode, useEffect, useState } from "react";
import { SegmentedControl } from "@/components/ui/SegmentedControl";

type Theme = "light" | "dark";
type Density = "comfortable" | "compact";

/** Frames the design page with its own theme and density, so previewing never changes the app's settings. */
export function Preview({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>("light");
  const [density, setDensity] = useState<Density>("comfortable");

  useEffect(() => {
    const saved = localStorage.getItem("paprish.theme");
    const dark = saved ? saved === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
    setTheme(dark ? "dark" : "light");
  }, []);

  return (
    <div
      data-theme={theme}
      data-density={density}
      className="flex h-dvh flex-col bg-page text-body"
    >
      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-dashed border-line-strong bg-subtle px-4 py-1.5">
        <span className="font-mono text-caption tracking-[0.08em] text-muted uppercase">
          Design preview
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-3">
          <SegmentedControl<Theme>
            label="Preview theme"
            size="sm"
            value={theme}
            onChange={setTheme}
            options={[
              { value: "light", label: "Light" },
              { value: "dark", label: "Dark" },
            ]}
          />
          <SegmentedControl<Density>
            label="Preview density"
            size="sm"
            value={density}
            onChange={setDensity}
            options={[
              { value: "comfortable", label: "Comfortable" },
              { value: "compact", label: "Compact" },
            ]}
          />
        </div>
      </div>
      <div className="min-h-0 flex-1">{children}</div>
    </div>
  );
}
