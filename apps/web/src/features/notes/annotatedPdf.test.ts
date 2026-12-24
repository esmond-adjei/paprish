import {
  degrees,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  type PDFNumber,
} from "pdf-lib";
import { expect, test } from "vitest";
import type { Annotation } from "@/types/library";
import { annotatedPdf } from "./annotatedPdf";

const note = (over: Partial<Annotation>): Annotation => ({
  id: "a1",
  paper_id: "p",
  page: 1,
  bboxes: [{ page: 1, x0: 72, y0: 100, x1: 300, y1: 112 }],
  quote: "A quote",
  color: "green",
  comment: "",
  created_at: "",
  updated_at: "",
  ...over,
});

async function annotsOf(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes);
  return doc
    .getPages()
    .map((p) => (p.node.Annots()?.asArray() ?? []).map((ref) => doc.context.lookup(ref, PDFDict)));
}

const nums = (a: PDFArray) => a.asArray().map((v) => (v as PDFNumber).asNumber());
const text = (d: PDFDict, key: string) => d.lookup(PDFName.of(key), PDFHexString).decodeText();

test("each highlight becomes a Highlight annotation on its pages, flipped to PDF space", async () => {
  const blank = await PDFDocument.create();
  blank.addPage([612, 792]);
  blank.addPage([612, 792]);
  const out = await annotatedPdf((await blank.save()).buffer as ArrayBuffer, [
    note({ comment: "Why this bound?" }),
    note({
      id: "a2",
      color: undefined,
      bboxes: [
        { page: 1, x0: 72, y0: 700, x1: 200, y1: 712 },
        { page: 2, x0: 72, y0: 50, x1: 150, y1: 62 },
      ],
    }),
  ]);

  const [first = [], second = []] = await annotsOf(out);
  expect(first).toHaveLength(2);
  expect(second).toHaveLength(1);
  const [a] = first;
  if (!a) throw new Error("no annotation");
  expect(a.get(PDFName.of("Subtype"))).toBe(PDFName.of("Highlight"));
  expect(nums(a.lookup(PDFName.of("Rect"), PDFArray))).toEqual([72, 680, 300, 692]);
  expect(nums(a.lookup(PDFName.of("QuadPoints"), PDFArray))).toEqual([
    72, 692, 300, 692, 72, 680, 300, 680,
  ]);
  expect(text(a, "Contents")).toBe("Why this bound?");
  expect(a.lookup(PDFName.of("AP"), PDFDict).has(PDFName.of("N"))).toBe(true);
  // No comment: the quote is the note. No colour: yellow.
  const [, b] = first;
  if (!b) throw new Error("no second annotation");
  expect(text(b, "Contents")).toBe("A quote");
  expect(nums(b.lookup(PDFName.of("C"), PDFArray))).toEqual([1, 0.89, 0.29]);
});

test.each([
  [90, [40, 500, 52, 580]],
  [180, [32, 40, 112, 52]],
  [270, [560, 212, 572, 292]],
])("a highlight on a page turned %i degrees lands where it was shown", async (angle, rect) => {
  const blank = await PDFDocument.create();
  blank.addPage([612, 792]).setRotation(degrees(angle));
  const out = await annotatedPdf((await blank.save()).buffer as ArrayBuffer, [
    note({ bboxes: [{ page: 1, x0: 500, y0: 40, x1: 580, y1: 52 }] }),
  ]);
  const [[a] = []] = await annotsOf(out);
  expect(a && nums(a.lookup(PDFName.of("Rect"), PDFArray))).toEqual(rect);
});

test("a box on a page the file does not have is skipped", async () => {
  const blank = await PDFDocument.create();
  blank.addPage();
  const out = await annotatedPdf((await blank.save()).buffer as ArrayBuffer, [
    note({ bboxes: [{ page: 9, x0: 0, y0: 0, x1: 1, y1: 1 }] }),
  ]);
  expect(await annotsOf(out)).toEqual([[]]);
});
