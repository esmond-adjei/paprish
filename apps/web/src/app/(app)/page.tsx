import type { Metadata } from "next";
import { LibraryPage } from "@/features/library/LibraryPage";

export const metadata: Metadata = { title: "Paprish" };

export default function Home() {
  return <LibraryPage />;
}
