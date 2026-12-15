import { Progress as Bar } from "@/components/ui/Loading";
import type { PaperRecord } from "@/types/library";
import { workPercent } from "./parts";

export const STAGE: Partial<Record<PaperRecord["status"], string>> = {
  fetching: "Downloading the PDF",
  parsing: "Reading the pages",
  extracting: "Building the map",
  verifying: "Checking the map against the paper",
};

export function Progress({ paper }: { paper: PaperRecord }) {
  const label = STAGE[paper.status] ?? "Working";
  const detail = paper.progress?.message;
  return (
    <Bar
      label={label}
      value={workPercent(paper) / 100}
      stage={detail && detail !== label ? `${label}. ${detail}` : label}
    />
  );
}
