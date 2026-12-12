import type { Metadata } from "next";
import { LibraryMock } from "./LibraryMock";

export const metadata: Metadata = { title: "Library mockup, Paprish" };

export default function LibraryMockPage() {
  return <LibraryMock />;
}
