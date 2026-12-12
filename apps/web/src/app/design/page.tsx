import type { Metadata } from "next";
import { Catalogue } from "./Catalogue";
import { Preview } from "./Preview";

export const metadata: Metadata = { title: "Design system, Paprish" };

export default function DesignPage() {
  return (
    <Preview>
      <Catalogue />
    </Preview>
  );
}
