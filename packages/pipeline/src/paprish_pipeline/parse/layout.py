"""Finds a page's regions (text, headings, captions, references) in reading order, with a small model on the CPU."""

import sys
from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import Path

import httpx2
import numpy as np
import onnxruntime as ort  # type: ignore[import-untyped]
import pypdfium2 as pdfium
import pypdfium2.raw as pdfium_c

from paprish_pipeline.onnx import options

MODEL_FOLDER = "layout-v4"
MODEL_FILE = "PP-DocLayoutV4-int8.onnx"
# PP-DocLayoutV4 (Apache-2.0), pinned; the int8 file is 37 MB.
SOURCE = "https://huggingface.co/aloudreader/PP-DocLayoutV4-int8/resolve/5c1ce8100c61c0e9793c6dd5bd04bb25d403e018"
SIDE = 800
MIN_SCORE = 0.5
LABELS = [
    "abstract",
    "algorithm",
    "aside_text",
    "chart",
    "content",
    "display_formula",
    "doc_title",
    "figure_title",
    "footer",
    "footer_image",
    "footnote",
    "formula_number",
    "header",
    "header_image",
    "image",
    "inline_formula",
    "number",
    "paragraph_title",
    "reference",
    "reference_content",
    "seal",
    "table",
    "text",
    "vertical_text",
    "vision_footnote",
]


@dataclass
class Region:
    label: str
    score: float
    x0: float
    y0: float
    x1: float
    y1: float

    @property
    def area(self) -> float:
        return max(0.0, self.x1 - self.x0) * max(0.0, self.y1 - self.y0)

    def overlap(self, other: Region) -> float:
        """The shared area, as a part of the smaller region."""
        w = min(self.x1, other.x1) - max(self.x0, other.x0)
        h = min(self.y1, other.y1) - max(self.y0, other.y0)
        small = min(self.area, other.area)
        return w * h / small if w > 0 and h > 0 and small > 0 else 0.0


class Layout:
    def __init__(self, model: Path) -> None:
        # Two papers are read at once, so together they take half the cores.
        self.session = ort.InferenceSession(str(model), options(0.25), providers=["CPUExecutionProvider"])

    def __call__(self, image: np.ndarray, width: float, height: float) -> list[Region]:
        """The regions of one page, drawn as SIDE x SIDE RGB, in reading order and in PDF points from the top left."""
        pixels = np.ascontiguousarray(image.transpose(2, 0, 1)[None]).astype(np.float32) / 255
        found, count, query, before, _, *_ = self.session.run(
            None,
            {
                "image": pixels,
                "im_shape": np.full((1, 2), SIDE, np.float32),
                "scale_factor": np.ones((1, 2), np.float32),
            },
        )
        rows = found[: int(count[0])]
        keep = np.flatnonzero((rows[:, 1] > MIN_SCORE) & (rows[:, 0] >= 0))
        if not len(keep):
            return []
        queries = query[0][: len(rows)][keep]
        # before[i, j] scores "i is read before j", so summing a column ranks j.
        ahead = 1 / (1 + np.exp(-before[0][np.ix_(queries, queries)].clip(-50, 50)))
        np.fill_diagonal(ahead, 0)
        regions = []
        for k in np.argsort(ahead.sum(0), kind="stable"):
            label, score, *quad = rows[keep[k]]
            xs, ys = np.array(quad[0::2]) * width / SIDE, np.array(quad[1::2]) * height / SIDE
            regions.append(
                Region(LABELS[int(label)], float(score), *(float(v) for v in (xs.min(), ys.min(), xs.max(), ys.max())))
            )
        return without_repeats(regions)


def without_repeats(regions: Iterable[Region]) -> list[Region]:
    """Drops a region that covers the same place as a surer one; a reference list keeps its entries."""
    regions = list(regions)
    kept: list[Region] = []
    for r in sorted(regions, key=lambda r: -r.score):
        nested = {"reference", "inline_formula"}
        if any(
            r.overlap(k) > 0.8 and min(r.area, k.area) > 0.5 * max(r.area, k.area)
            for k in kept
            if not (nested & {r.label, k.label}) or k.label == r.label
        ):
            continue
        kept.append(r)
    return [r for r in regions if any(r is k for k in kept)]


def draw(page: pdfium.PdfPage) -> np.ndarray:
    """The page stretched to the model's square, as RGB."""
    bitmap = pdfium.PdfBitmap.new_native(SIDE, SIDE, pdfium_c.FPDFBitmap_BGRx)
    bitmap.fill_rect((255, 255, 255, 255), 0, 0, SIDE, SIDE)
    pdfium_c.FPDF_RenderPageBitmap(bitmap, page, 0, 0, SIDE, SIDE, 0, pdfium_c.FPDF_ANNOT)
    image: np.ndarray = bitmap.to_numpy()[:, :, 2::-1].copy()
    bitmap.close()
    return image


def load(folder: Path) -> Layout | None:
    """The model in `folder`, or None when it has not been downloaded."""
    return Layout(folder / MODEL_FILE) if (folder / MODEL_FILE).exists() else None


def download(folder: Path) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    target = folder / MODEL_FILE
    if target.exists():
        return
    partial = target.with_suffix(".part")
    with (
        httpx2.Client(follow_redirects=True, timeout=60) as client,
        client.stream("GET", f"{SOURCE}/{MODEL_FILE}") as response,
        partial.open("wb") as out,
    ):
        response.raise_for_status()
        for chunk in response.iter_bytes(1 << 20):
            out.write(chunk)
    partial.replace(target)


if __name__ == "__main__":
    download(Path(sys.argv[1]) / MODEL_FOLDER)
