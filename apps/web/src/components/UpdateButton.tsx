"use client";

import { ArrowDownCircle, RotateCw } from "lucide-react";
import { useEffect, useState } from "react";
import type { DesktopUpdate } from "@/lib/api";
import { Button } from "./ui/Button";

/** In the desktop app, offers a newer version: a restart when it has downloaded, or its release page. */
export function UpdateButton() {
  const [update, setUpdate] = useState<DesktopUpdate | null>(null);
  useEffect(() => window.paprish?.onUpdate(setUpdate), []);
  if (!update) return null;
  return (
    <Button
      variant="ghost"
      size="sm"
      icon={update.ready ? RotateCw : ArrowDownCircle}
      title={`Paprish ${update.version}`}
      onClick={() => window.paprish?.applyUpdate()}
    >
      {update.ready ? "Restart to update" : "Update available"}
    </Button>
  );
}
