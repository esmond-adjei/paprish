import type { Metadata } from "next";
import { AppMock } from "../AppMock";

export const metadata: Metadata = { title: "Library mockup, Paprish" };

export default function LibraryMockPage() {
  return <AppMock initial="library" />;
}
