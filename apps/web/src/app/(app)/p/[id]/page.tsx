"use client";

import { useParams } from "next/navigation";
import { useTabs } from "@/stores/tabs";

/** The app frame draws open papers itself and keeps them alive behind other tabs; the route only names the window. */
export default function Paper() {
  const { id } = useParams<{ id: string }>();
  const title = useTabs((s) => s.papers.find((p) => p.id === decodeURIComponent(id))?.title);
  return <title>{title ? `${title}, Paprish` : "Paprish"}</title>;
}
