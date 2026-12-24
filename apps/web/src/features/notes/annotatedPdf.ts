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

/** A point in PDF space, from one in points measured from the top left of the page as shown. */
function placed(page: PDFPage, x: number, y: number): [number, number] {
  const crop = page.getCropBox();
  const turned = ((page.getRotation().angle % 360) + 360) % 360;
  const [u, v] =
    turned === 90
      ? [y, x]
      : turned === 180
        ? [crop.width - x, y]
        : turned === 270
          ? [crop.width - y, crop.height - x]
          : [x, crop.height - y];
  return [n(crop.x + u), n(crop.y + v)];
}

const around = (points: [number, number][]) => {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as const;
};

function highlight(doc: PDFDocument, page: PDFPage, a: Annotation, boxes: BBox[]) {
  // Each box's corners as shown: top left, top right, bottom left, bottom right.
  const quads = boxes.map((b) => [
    placed(page, b.x0, b.y0),
    placed(page, b.x1, b.y0),
    placed(page, b.x0, b.y1),
    placed(page, b.x1, b.y1),
  ]);
  const rect = [...around(quads.flat())];
  const colour = RGB[a.color ?? "yellow"];
  // Drawn as well as described, so viewers that do not draw highlights themselves still show it.
  const paint = quads
    .map(around)
    .map(
      ([left, bottom, right, top]) =>
        `${left} ${bottom} ${n(right - left)} ${n(top - bottom)} re f`,
    )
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
    QuadPoints: quads.flat(2),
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
