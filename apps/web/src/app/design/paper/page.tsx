import type { Metadata } from "next";
import { PaperMock } from "./PaperMock";

export const metadata: Metadata = { title: "Paper mockup, Paprish" };

export default function PaperMockPage() {
  return <PaperMock />;
}
