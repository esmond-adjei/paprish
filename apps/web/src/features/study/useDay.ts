import { useEffect, useState } from "react";
import { localDay } from "@/lib/reading";

const CHECK_MS = 60_000;

/** The reader's calendar day, kept right in a window left open past midnight. */
export function useDay(): string {
  const [day, setDay] = useState(() => localDay());
  useEffect(() => {
    const look = () => setDay(localDay());
    const timer = window.setInterval(look, CHECK_MS);
    window.addEventListener("focus", look);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", look);
    };
  }, []);
  return day;
}
