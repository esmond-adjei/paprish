"""Scores PDF parsers against arXiv's HTML, which LaTeXML makes from the authors' source.

Run: uv run python eval/parsers.py data/parse [paper ...]
Each paper needs <id>.html and one <id>.<parser>.json per parser.
"""

import json
import re
import sys
from collections import Counter
from dataclasses import dataclass
from pathlib import Path

from lxml import html
from rapidfuzz import fuzz, process

from paprish_pipeline.parse.sentences import spans

PARSERS = ("grobid", "local")
_SIMPLE_END = re.compile(r"(?<=[.!?])\s+(?=[A-Z(\[])")


def words(text: str) -> list[str]:
    """Words of two letters or more, so symbols and formulas, which no two sources write alike, do not count."""
    return re.findall(r"[a-zß-ɏ]{2,}", text.lower().replace("­", ""))


_NAMED_CITE = re.compile(r"[(\[][^()\[\]]{0,300}?\b(?:19|20)\d{2}[a-z]?[^()\[\]]{0,20}[)\]]")


def norm(text: str) -> str:
    """The words without any "(Smith et al., 2019)", which the HTML side has no text for."""
    return " ".join(words(_NAMED_CITE.sub(" ", text)))


def heading(el: html.HtmlElement) -> str:
    for tag in el.xpath(f".//*[{has('ltx_tag')}]"):
        tag.drop_tree()
    return norm(el.text_content())


@dataclass
class Truth:
    sentences: list[str]
    prose: list[str]
    everything: set[tuple[str, ...]]
    headings: list[str]
    appendix: list[str]
    captions: set[str]
    references: list[str]


def has(cls: str) -> str:
    return f"contains(concat(' ', @class, ' '), ' {cls} ')"


def truth(path: Path) -> Truth:
    root = html.fromstring(path.read_bytes())
    for el in root.xpath(f"//math | //script | //style | //*[{has('ltx_note')}] | //*[{has('ltx_ERROR')}]"):
        el.drop_tree()
    for el in root.xpath(f"//cite | //*[{has('ltx_tag')}][not(ancestor::figure or ancestor::li)]"):
        if not el.xpath(f"ancestor::*[{has('ltx_title')}]"):
            el.text = " "
            for child in list(el):
                child.drop_tree()
    page = root.xpath(f"//article | //*[{has('ltx_page_content')}]")[0]
    body = [
        " ".join(p.text_content().split())
        for p in page.xpath(f".//p[{has('ltx_p')}]")
        if not p.xpath(
            f"ancestor::figure | ancestor::table | ancestor::*[{has('ltx_bibliography')}]"
            f" | ancestor::*[{has('ltx_appendix')}]"
            f" | ancestor::*[{has('ltx_authors')}] | ancestor::*[{has('ltx_acknowledgements')}]"
        )
    ]
    sentences = []
    for text in body:
        # Only breaks a plain rule and ours both see, so neither splitter is favoured.
        plain = {m.start() for m in _SIMPLE_END.finditer(text)} | {len(text)}
        ours = {0} | {b for _, b in spans(text)}
        sentences += [
            text[a:b]
            for a, b in spans(text)
            if b in plain and (a == 0 or (text[:a].rstrip() and len(text[:a].rstrip()) in ours & plain))
        ]
    headings, appendix = [], []
    for h in page.xpath(
        f".//*[{has('ltx_title')}][self::h2 or self::h3 or self::h4][not({has('ltx_title_document')})]"
    ):
        if h.xpath(f"ancestor::*[{has('ltx_appendix')}]") or "ltx_title_bibliography" in h.get("class"):
            appendix.append(heading(h))
            continue
        headings.append(heading(h))
    captions = {
        c for el in page.xpath(".//figcaption") if (c := figure_key(" ".join(el.text_content().split()))) is not None
    }
    refs = [norm(li.text_content()) for li in page.xpath(f".//li[{has('ltx_bibitem')}]")]
    return Truth(
        [s for s in sentences if len(words(s)) >= 6],
        body,
        grams(words(page.text_content())),
        headings,
        appendix,
        captions,
        refs,
    )


def figure_key(text: str) -> str | None:
    m = re.match(r"(fig|tab)\w*\.?\s*(?:[a-z]\.)?(\w+)", text.lower())
    return f"{m.group(1)} {m.group(2)}" if m else None


def grams(tokens: list[str], n: int = 4) -> set[tuple[str, ...]]:
    return {tuple(tokens[i : i + n]) for i in range(len(tokens) - n + 1)}


def part(found: int, total: int) -> float:
    return found / total if total else 1.0


def near(wanted: list[str], found: list[str], least: float) -> int:
    """How many wanted texts appear among the found ones."""
    if not found:
        return 0
    return sum(process.extractOne(w, found, scorer=fuzz.ratio, score_cutoff=least) is not None for w in wanted)


def score(doc: dict, t: Truth) -> dict[str, float]:
    body = [s for s in doc["sentences"] if s["section_id"]]
    said = [norm(s["text"]) for s in body]
    tokens = [w for s in body for w in norm(s["text"]).split()]
    wanted = grams([w for p in t.prose for w in norm(p).split()])
    mine = grams(tokens)
    heads = [norm(s["title"]) for s in doc["sections"] if s["title"] not in {"Untitled", "Abstract"}]
    heads = [h for h in heads if h]
    truths = [h for h in t.headings if h and h != "abstract"]
    known = [*truths, *t.appendix, "references", "appendix", "acknowledgements"]
    figures = {figure_key(f["label"]) for f in doc["figures"]}
    raws = [norm(b["raw"] or b["title"] or "") for b in doc["bibliography"]]
    titles = [norm(b["title"]) for b in doc["bibliography"] if b["title"]]
    titled = sum(any(len(x) > 8 and x in r for x in titles) for r in t.references)
    return {
        "text": part(len(wanted & mine), len(wanted)),
        "whole": part(near([norm(s) for s in t.sentences], said, 93), len(t.sentences)),
        "clean": part(len(mine & t.everything), len(mine)),
        "heads": part(near(truths, heads, 85), len(truths)),
        "true heads": part(near(heads, known, 85), len(heads)),
        "captions": part(len(t.captions & figures), len(t.captions)),
        "refs": part(near(t.references, raws, 75), len(t.references)),
        "ref titles": part(titled, len(t.references)),
    }


def main() -> None:
    folder = Path(sys.argv[1])
    ids = sys.argv[2:] or sorted(p.stem for p in folder.glob("*.html"))
    totals: dict[str, Counter[str]] = {p: Counter() for p in PARSERS}
    names = ["text", "whole", "clean", "heads", "true heads", "captions", "refs", "ref titles"]
    print(f"{'':22}" + "".join(f"{n:>11}" for n in names))
    for pid in ids:
        t = truth(folder / f"{pid}.html")
        for parser in PARSERS:
            got = score(json.loads((folder / f"{pid}.{parser}.json").read_text()), t)
            totals[parser].update(got)
            print(f"{pid:14}{parser:8}" + "".join(f"{100 * got[n]:11.0f}" for n in names))
    for parser in PARSERS:
        print(f"{'average':14}{parser:8}" + "".join(f"{100 * totals[parser][n] / len(ids):11.1f}" for n in names))


if __name__ == "__main__":
    main()
