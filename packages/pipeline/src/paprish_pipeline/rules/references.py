"""How a paper uses each work it cites, judged from where and how it cites it, without a model."""

import itertools
import math
import re
from collections import Counter, defaultdict
from dataclasses import dataclass

from papergraph import BibEntry, DocModel, Sentence
from paprish_pipeline.extract.models import RefJudgement, RefRole
from paprish_pipeline.rules.text import STOP, Idf, content, words

SECTION_KINDS = [
    ("related", re.compile(r"related|background|prior|literature|preliminar|previous", re.I)),
    ("intro", re.compile(r"introduction|motivation", re.I)),
    ("results", re.compile(r"experiment|result|evaluat|benchmark|comparison|ablation|performance|empirical", re.I)),
    ("conclusion", re.compile(r"conclusion|discussion|limitation|future work|summary", re.I)),
    ("method", re.compile(r"method|approach|model|architecture|framework|design|algorithm|formulation|system", re.I)),
]
CUES = {
    "builds_on": re.compile(
        r"\b(?:we (?:use|used|adopt|follow|employ|build on|extend|borrow|apply|implement|leverage|base)|"
        r"following|based on|builds? (?:on|upon)|extends?|inspired by|as (?:in|proposed in|described in)|"
        r"adapted from|introduced (?:in|by)|proposed (?:in|by)|employs?|adopts?|relies on|leverages?)\b",
        re.I,
    ),
    "departs_from": re.compile(
        r"\b(?:unlike|in contrast|instead of|rather than|whereas|however|limitations?|fails?|suffers?|"
        r"cannot|struggles?|drawbacks?|does not|do not|is not able|are not able|requires? .{0,20}expensive)\b",
        re.I,
    ),
    "compared_with": re.compile(
        r"\b(?:outperform\w*|compared? (?:to|with|against)|comparison|baselines?|state[- ]of[- ]the[- ]art|"
        r"versus|vs\.?|beats?|surpass\w*|improv\w* (?:over|upon)|previous best|better than|worse than|"
        r"competitive with|on par with)\b",
        re.I,
    ),
}
ROLE_NOTE = {
    "builds_on": "Work the paper builds on",
    "departs_from": "An approach the paper moves away from",
    "compared_with": "A baseline the paper compares against",
    "background": "Background the paper cites",
}
KIND_NAME = {
    "intro": "the introduction",
    "related": "related work",
    "method": "the method",
    "results": "the results",
    "conclusion": "the discussion",
}
GENERIC_TITLE = frozenset(
    """learning neural network networks deep model models data large scale efficient improving improved towards
    toward approach approaches method methods using based new analysis study system systems survey review training
    image images via fast simple better general generalized beyond case problem problems towards learn""".split()  # noqa: SIM905
)
# A name printed right before a citation, as in "IBC [12]" or "ByteNet (Kalchbrenner et al. 2016)".
_NAME_BEFORE = re.compile(r"([A-Z][A-Za-z0-9]*(?:[-+][A-Za-z0-9]+)*)\s*[(\[]?\s*$")


@dataclass
class Cited:
    bib: BibEntry
    sentences: list[Sentence]
    weight: float
    kinds: Counter[str]
    cues: defaultdict[str, float]
    compared: int = 0
    role: RefRole = "background"
    importance: float = 0.0


def section_kinds(doc: DocModel) -> dict[str | None, str]:
    """The kind of each section, taken from its own title or the top-level section it sits under."""
    out: dict[str | None, str] = {}
    top = ""
    n = len(doc.sections)
    for i, sec in enumerate(doc.sections):
        if sec.level == 1:
            top = sec.title
        kind = next((k for k, p in SECTION_KINDS if p.search(sec.title)), None)
        kind = kind or next((k for k, p in SECTION_KINDS if p.search(top)), None)
        if kind is None:
            kind = "intro" if i < max(1, n // 8) else "conclusion" if i > n * 0.85 else "method"
        out[sec.id] = kind
    return out


def gather(doc: DocModel) -> dict[str, Cited]:
    kinds = section_kinds(doc)
    bibs = {b.id: b for b in doc.bibliography}
    found: dict[str, Cited] = {}
    for s in doc.sentences:
        ids = [b for b in dict.fromkeys(s.bib_ids) if b in bibs]
        if not ids:
            continue
        kind = "intro" if s.section == "Abstract" else kinds.get(s.section_id, "method")
        # A sentence citing a long list says less about each work than one citing it alone.
        share = 1 / math.sqrt(len(ids))
        roles = [role for role, cue in CUES.items() if cue.search(s.text)]
        for b in ids:
            c = found.setdefault(b, Cited(bibs[b], [], 0.0, Counter(), defaultdict(float)))
            c.sentences.append(s)
            c.weight += share
            c.kinds[kind] += 1
            for role in roles:
                c.cues[role] += share
    _count_names(doc, found, kinds)
    return found


def aliases(doc: DocModel) -> dict[str, set[str]]:
    """Short names the paper gives cited works, read from the words just before each citation marker."""
    texts = {s.id: s.text for s in doc.sentences}
    out: dict[str, set[str]] = {}
    for cite in doc.citations:
        text = texts.get(cite.sentence_id or "", "")
        marker = cite.text.strip()
        if cite.bib_id is None:
            continue
        if not marker.startswith("[") and not re.search(r"[A-Za-z]", marker):
            continue
        at = text.find(marker)
        m = _NAME_BEFORE.search(text[max(0, at - 32) : at]) if at > 0 else None
        if m:
            name = m.group(1)
            looks_named = sum(ch.isupper() or ch.isdigit() for ch in name) >= 2 and len(name) >= 3
            if looks_named and name.lower() not in STOP:
                out.setdefault(cite.bib_id, set()).add(name)
    return out


def _count_names(doc: DocModel, found: dict[str, Cited], kinds: dict[str | None, str]) -> None:
    """Works named in the results or in a table are being compared, even where they are not cited again."""
    names = {b: ns for b, ns in aliases(doc).items() if b in found}
    if not names:
        return
    places = [s.text for s in doc.sentences if kinds.get(s.section_id) == "results"]
    places += [f.caption for f in doc.figures if f.kind == "table" and f.caption]
    for b, ns in names.items():
        pattern = re.compile(r"(?<![\w-])(?:" + "|".join(re.escape(n) for n in ns) + r")(?![\w-])")
        found[b].compared = sum(bool(pattern.search(t)) for t in places)


def judge(c: Cited, most: float) -> None:
    score: dict[RefRole, float] = {
        "builds_on": c.cues["builds_on"] + 0.4 * c.kinds["method"],
        "departs_from": 1.2 * c.cues["departs_from"],
        "compared_with": 1.5 * c.cues["compared_with"] + 1.2 * c.kinds["results"] + min(c.compared, 4),
    }
    role, best = max(score.items(), key=lambda kv: kv[1])
    only_context = not (c.kinds["method"] or c.kinds["results"] or c.compared)
    weak = best < 0.8 or (only_context and best < 1.0)
    unseen = role == "compared_with" and not (c.kinds["results"] or c.compared) and c.cues["compared_with"] < 1
    if weak or unseen:
        role = "background"
    use = math.log1p(c.weight + 0.5 * c.compared) / math.log1p(most) if most > 0 else 0
    importance = (
        0.2 + 0.4 * min(use, 1) + 0.15 * bool(c.kinds["method"]) + 0.15 * bool(c.kinds["results"] or c.compared)
    )
    if role == "background":
        importance *= 0.75
    c.role, c.importance = role, round(min(importance, 1.0), 2)


def themes(chosen: list[Cited]) -> dict[str, str]:
    """Lanes named by a phrase several titles share; works that share none fall back to their role."""
    stems: dict[str, set[str]] = {}
    surface: dict[str, Counter[str]] = {}
    for c in chosen:
        title = c.bib.title or ""
        ws = [w for w in words(title) if w not in STOP and len(w) > 2]
        grams = {w for w in ws if w not in GENERIC_TITLE} | {
            f"{a} {b}" for a, b in itertools.pairwise(ws) if not (a in GENERIC_TITLE and b in GENERIC_TITLE)
        }
        stems[c.bib.id] = grams
        for g in grams:
            surface.setdefault(g, Counter())[g] += 1
    df = Counter(g for gs in stems.values() for g in gs)
    out: dict[str, str] = {}
    shared = sorted(
        (g for g, n in df.items() if n >= 2 and n <= max(2, len(chosen) * 0.6)),
        key=lambda g: (-df[g] - 0.5 * (" " in g), g),
    )
    for g in shared:
        members = [c for c in chosen if g in stems[c.bib.id] and c.bib.id not in out]
        if len(members) >= (2 if " " in g else 3):
            for c in members:
                out[c.bib.id] = g[0].upper() + g[1:]
    lanes = {"builds_on": "Built on", "compared_with": "Baselines", "departs_from": "Alternatives"}
    for c in chosen:
        out.setdefault(c.bib.id, lanes.get(c.role, "Background"))
    return out


def note(c: Cited) -> str:
    times = len(c.sentences)
    where = [KIND_NAME[k] for k, _ in c.kinds.most_common(2) if k in KIND_NAME]
    cited = "Cited once" if times == 1 else f"Cited {times} times"
    return f"{ROLE_NOTE[c.role]}. {cited}, in {' and '.join(where)}." if where else f"{ROLE_NOTE[c.role]}."


def relates(c: Cited, topics: dict[str, tuple[str, set[str]]], idf: Idf) -> str | None:
    """The topic that quotes a citing sentence, else the one sharing the most telling words with them."""
    sids = {s.id for s in c.sentences}
    for tid, (_, quoted) in topics.items():
        if sids & quoted:
            return tid
    said = set(content(" ".join(s.text for s in c.sentences)))
    best, best_score = None, 0.0
    for tid, (text, _) in topics.items():
        score = sum(idf(w) for w in said & set(content(text)))
        if score > best_score:
            best, best_score = tid, score
    return best if best_score >= 6 else None


def judge_references(doc: DocModel, topics: dict[str, tuple[str, set[str]]] | None = None) -> list[RefJudgement]:
    """A judgement for every cited work; `topics` maps a node id to its text and the sentence ids it quotes."""
    found = gather(doc)
    if not found:
        return []
    most = max(c.weight for c in found.values())
    for c in found.values():
        judge(c, most)
    chosen = list(found.values())
    lanes = themes(chosen)
    idf = Idf(s.text for s in doc.sentences)
    return [
        RefJudgement(
            bib_id=c.bib.id,
            role=c.role,
            theme=lanes[c.bib.id],
            importance=c.importance,
            relates_to=relates(c, topics or {}, idf),
            note=note(c),
        )
        for c in chosen
    ]
