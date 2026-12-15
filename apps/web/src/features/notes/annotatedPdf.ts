import { PDFDocument, PDFHexString, type PDFPage } from "pdf-lib";
import type { Annotation, BBox } from "@/types/library";

type Rgb = [number, number, number];

// Fixed colours, as the app's own follow its theme.
const RGB: Record<NonNullable<Annotation["color"]>, Rgb> = {
  yellow: [1, 0.89, 0.29],
  red: [1, 0.55, 0.55],
  green: [0.55, 0.88, 0.55],
  blue: [0.55, 0.75, 1],
  purple: [0.8, 0.65, 1],
  orange: [1, 0.72, 0.4],
  gray: [0.8, 0.8, 0.8],
};

const n = (v: number) => Number(v.toFixed(2));

/** A box in PDF space, from one in points measured from the page's top left. */
function placed(page: PDFPage, b: BBox) {
  const crop = page.getCropBox();
  return {
    left: n(crop.x + b.x0),
    right: n(crop.x + b.x1),
    top: n(crop.y + crop.height - b.y0),
    bottom: n(crop.y + crop.height - b.y1),
  };
}

function highlight(doc: PDFDocument, page: PDFPage, a: Annotation, boxes: BBox[]) {
  const rects = boxes.map((b) => placed(page, b));
  const rect = [
    Math.min(...rects.map((r) => r.left)),
    Math.min(...rects.map((r) => r.bottom)),
    Math.max(...rects.map((r) => r.right)),
    Math.max(...rects.map((r) => r.top)),
  ];
  const colour = RGB[a.color ?? "yellow"];
  // Drawn as well as described, so viewers that do not draw highlights themselves still show it.
  const paint = rects
    .map((r) => `${r.left} ${r.bottom} ${n(r.right - r.left)} ${n(r.top - r.bottom)} re f`)
    .join("\n");
  const look = doc.context.stream(`/G gs ${colour.join(" ")} rg\n${paint}`, {
    Type: "XObject",
    Subtype: "Form",
    BBox: rect,
    Resources: { ExtGState: { G: { Type: "ExtGState", BM: "Multiply" } } },
  });
  const annot = doc.context.obj({
    Type: "Annot",
    Subtype: "Highlight",
    F: 4,
    Rect: rect,
    // Each box's corners: top left, top right, bottom left, bottom right.
    QuadPoints: rects.flatMap((r) => [
      r.left,
      r.top,
      r.right,
      r.top,
      r.left,
      r.bottom,
      r.right,
      r.bottom,
    ]),
    C: colour,
    T: PDFHexString.fromText("Paprish"),
    Contents: PDFHexString.fromText(a.comment || a.quote || ""),
    NM: PDFHexString.fromText(`paprish-${a.id}`),
    AP: { N: doc.context.register(look) },
  });
  page.node.addAnnot(doc.context.register(annot));
}

/** A copy of the paper with each highlight as a PDF Highlight annotation, its comment as the note. */
export async function annotatedPdf(original: ArrayBuffer, annotations: Annotation[]) {
  const doc = await PDFDocument.load(original, { ignoreEncryption: true });
  const pages = doc.getPages();
  for (const a of annotations) {
    const byPage = new Map<number, BBox[]>();
    for (const b of a.bboxes ?? []) byPage.set(b.page, [...(byPage.get(b.page) ?? []), b]);
    for (const [number, boxes] of byPage) {
      const page = pages[number - 1];
      if (page) highlight(doc, page, a, boxes);
    }
  }
  return doc.save();
}
