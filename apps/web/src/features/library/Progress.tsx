import type { PaperRecord } from "@/types/library";

const STAGE: Partial<Record<PaperRecord["status"], string>> = {
  fetching: "Downloading the PDF",
  parsing: "Reading the pages",
  extracting: "Building the map",
  verifying: "Checking the map against the paper",
};

export function Progress({ paper }: { paper: PaperRecord }) {
  const percent = Math.round(paper.progress?.percent ?? 0);
  const label = STAGE[paper.status] ?? "Working";
  const detail = paper.progress?.message;
  return (
    <div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-1 bg-hover"
      >
        <div className="h-full bg-accent transition-[width]" style={{ width: `${percent}%` }} />
      </div>
      <p className="mt-1.5 text-[13px] text-muted">
        {label}
        {detail && detail !== label ? `. ${detail}` : ""}
      </p>
    </div>
  );
}
