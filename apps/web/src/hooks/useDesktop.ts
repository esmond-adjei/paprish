"use client";

import { useEffect, useState } from "react";

/** The desktop app's bridge, or null in a browser; read after mount, as the server never has it. */
export function useDesktop(): Window["paprish"] | null {
  const [desktop, setDesktop] = useState<Window["paprish"] | null>(null);
  useEffect(() => setDesktop(window.paprish ?? null), []);
  return desktop;
}
