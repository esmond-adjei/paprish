import type { Metadata } from "next";
import { AppMock } from "../AppMock";

export const metadata: Metadata = { title: "Paper mockup, Paprish" };

export default function PaperMockPage() {
  return <AppMock initial="paper" />;
}
