import type { PDFWorker } from "pdfjs-dist";

const early = new Map<string, Promise<ArrayBuffer | null>>();
let worker: Promise<PDFWorker> | undefined;

/** One PDF worker for every paper, started ahead: it takes a few hundred ms to boot. */
export function pdfWorker(): Promise<PDFWorker> {
  worker ??= import("pdfjs-dist").then((pdfjs) => {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
      "pdfjs-dist/build/pdf.worker.min.mjs",
      import.meta.url,
    ).toString();
    return new pdfjs.PDFWorker();
  });
  return worker;
}

/** Starts what opening a paper waits on (its PDF, the reader and the map), while the page is still drawing. */
export function warmPaper(pdfUrl: string): void {
  if (!early.has(pdfUrl)) {
    early.set(
      pdfUrl,
      fetch(pdfUrl, { cache: "no-store" })
        .then((r) => (r.ok ? r.arrayBuffer() : null))
        .catch(() => null),
    );
    // Unclaimed when the reader stays closed, so let it go.
    setTimeout(() => early.delete(pdfUrl), 30_000);
  }
  // The viewer module reads the library from a global that the first import sets.
  void pdfWorker().then(() => import("pdfjs-dist/web/pdf_viewer.mjs"));
  void import("@/features/reader/Reader");
  void import("@/features/map/canvas/Stage");
}

/** The PDF fetched ahead, once; null when there is none, and the reader then loads it itself. */
export async function takePdf(pdfUrl: string): Promise<Uint8Array | null> {
  const ahead = early.get(pdfUrl);
  early.delete(pdfUrl);
  const data = ahead ? await ahead : null;
  return data ? new Uint8Array(data) : null;
}
