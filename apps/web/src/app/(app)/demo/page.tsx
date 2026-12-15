import type { Metadata } from "next";
import { MapPage } from "./MapPage";

export const metadata: Metadata = { title: "Sample map, Paprish" };

export default async function Demo({ searchParams }: PageProps<"/demo">) {
  const q = await searchParams;
  const n = Number(q.synthetic);
  const seed = Number(q.seed);
  return (
    <MapPage
      synthetic={Number.isFinite(n) && n > 0 ? Math.min(n, 5000) : null}
      seed={Number.isFinite(seed) && seed > 0 ? seed : 1}
      bench={q.bench === "1"}
    />
  );
}
