import { Progress as Bar } from "@/components/ui/Loading";
import type { PaperRecord } from "@/types/library";
import { workPercent } from "./parts";

export const STAGE: Partial<Record<PaperRecord["status"], string>> = {
  fetching: "Downloading the PDF",
  parsing: "Reading the pages",
  extracting: "Building the map",
  verifying: "Checking the map against the paper",
};

// The API's message for a paper queued behind others being read.
const WAITING = "Waiting to read";

export const isWaiting = (p: PaperRecord) =>
  p.status === "parsing" && p.progress?.message === WAITING;

export const stageOf = (p: PaperRecord) =>
  isWaiting(p) ? WAITING : (STAGE[p.status] ?? "Working");

export function Progress({ paper }: { paper: PaperRecord }) {
  const label = stageOf(paper);
  const detail = isWaiting(paper) ? undefined : paper.progress?.message;
  return (
    <Bar
      label={label}
      value={workPercent(paper) / 100}
      stage={detail && detail !== label ? `${label}. ${detail}` : label}
    />
  );
}
