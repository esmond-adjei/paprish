"""A glossary without a model: abbreviations by the Schwartz-Hearst algorithm, and terms the paper defines itself.

Every meaning is the paper's own wording, so it is true to the paper by construction.
"""

import re
from dataclasses import dataclass, field

from papergraph import DocModel, Glossary, Sentence
from paprish_pipeline.extract.models import TermOut, TermsOut
from paprish_pipeline.extract.terms import clean_terms
from paprish_pipeline.rules.text import STOP

MODEL = "rules"
MAX_TERMS = 60
MEANING_CHARS = 240
SKIP_SECTIONS = re.compile(r"acknowledg|reference|bibliograph|appendix", re.I)
NOT_A_TERM = frozenset(
    """this that these those it its we our they their which such each both one some all here there table figure
    section equation eq fig the a an""".split()  # noqa: SIM905
)

_PAREN = re.compile(r"\(([^()]{1,120})\)")
_CITATION_LIKE = re.compile(
    r"^(?:[\d,\s\-\u2013.%]+|[ivx]+|[a-z])$|^(?:e\.g\.|i\.e\.|see |cf\.|eq|equation|fig|table|section)", re.I
)
_KIND = (
    r"method|model|technique|algorithm|framework|architecture|approach|function|metric|measure|dataset|benchmark|"
    r"corpus|network|mechanism|procedure|variant|layer|loss|task|process|objective|module|operator|score"
)
_TERM = r"(?P<term>[A-Za-z][\w\-]*(?: [A-Za-z0-9][\w\-]*){0,4}?)"
_NAMED = r"[\"“']?(?P<term>[A-Z][\w\-]*(?: [A-Z0-9][\w\-]*){0,3})[\"”']?(?=[\s,.;:)]|$)"
DEFINITIONS = [
    re.compile(rf"\b[Ww]e define (?:the |a |an )?{_TERM} (?:as|to be)\b"),
    re.compile(rf"^(?:The |A |An )?{_TERM} (?:is|are) defined (?:as|to be)\b"),
    re.compile(rf"^(?:The |A |An )?{_TERM} (?:refers|refer) to\b"),
    re.compile(rf"^(?:The |A |An )?{_TERM},? (?:denotes|stands for|means)\b"),
    re.compile(
        r"\b(?:[Ww]e (?:call|term|name|dub)|(?:is|are) (?:called|termed|named|dubbed|known as)) "
        rf"(?:this |it |them |the |our )?(?:[a-z]+ ){{0,2}}{_NAMED}"
    ),
    re.compile(rf"\bwhich we (?:call|term|name|refer to as) {_NAMED}"),
    re.compile(
        r"^(?:The |A |An |Our )?(?P<term>[A-Z][\w\-]*(?: [A-Za-z0-9][\w\-]*){0,3}) "
        rf"(?:is|are) (?:a|an) (?:\w+ ){{0,3}}?(?:{_KIND})\b"
    ),
]
GENERIC_HEADING = frozenset(
    """introduction conclusion conclusions related work background experiment experiments result results discussion
    training evaluation setup method methods approach overview model models architecture data hardware schedule
    optimizer regularization analysis limitations limitation future appendix details implementation ablation
    ablations baselines baseline datasets metrics preliminaries problem formulation summary motivation
    contributions notation abstract acknowledgments acknowledgements references experimental settings setting
    our why how what main performance comparison comparisons study studies case cases overall additional more
    further other design system following numbers lemma theorem proof definition corollary proposition remark
    example""".split()  # noqa: SIM905
)
NAME = re.compile(
    r"(?<![\w-])([A-Z]-[a-z][\w\-]*|[A-Z][a-z]+[A-Z][\w]*|[A-Z]{2,}[\w\-]*|[A-Z][a-z]{2,}(?:-[A-Z0-9][\w]*)+|[A-Z][\w]*\d[\w\-]*)(?![\w-])"
)
MIN_NAME_USES = 3
_VERBS = frozenset(["is", "are", "was", "were", "be", "been", "has", "have", "had", "can", "will", "may", "we"])
_PLAIN = re.compile(r"[A-Za-z0-9][A-Za-z0-9 \-/'&.+]*")
NOT_PROSE = re.compile(r"\b(?:funded|grant|supported by|foundation|fond|acknowledg|e-?mail|@)", re.I)
# "The policy is a mapping ...": a lowercase noun phrase the paper keeps using, then what it is.
DESCRIBED = re.compile(
    r"^(?:The |A |An )?(?P<term>[a-z][a-z\-]+(?: [a-z][a-z\-]+){0,3})(?: \S{1,4})?,? "
    r"(?:is|are|refers to|denotes|represents|measures) (?:the|a|an|defined|given|how|whether|what)\b"
)
MIN_DESCRIBED_USES = 3
DATASET = re.compile(
    r"\b(?:the )?(?P<term>[A-Z][\w\-]*(?: [A-Z0-9][\w\-]*){0,3}) (?:dataset|benchmark|corpus|treebank)s?\b"
)


def best_long_form(short: str, long: str) -> str | None:
    """Schwartz and Hearst (2003): match the short form's characters right to left inside the long form."""
    s = len(short) - 1
    i = len(long) - 1
    while s >= 0:
        c = short[s].lower()
        if not c.isalnum():
            s -= 1
            continue
        # The first character of the short form must start a word of the long form.
        while i >= 0 and (long[i].lower() != c or (s == 0 and i > 0 and long[i - 1].isalnum())):
            i -= 1
        if i < 0:
            return None
        i -= 1
        s -= 1
    start = long.rfind(" ", 0, i + 1) + 1
    return long[start:].strip()


def _short_form(text: str) -> bool:
    t = text.strip()
    return (
        2 <= len(t) <= 10
        and len(t.split()) <= 2
        and t[0].isalnum()
        and any(ch.isupper() for ch in t)
        and any(ch.isalpha() for ch in t)
        and not _CITATION_LIKE.match(t)
    )


def abbreviations(text: str) -> list[tuple[str, str, int]]:
    """Pairs of (short form, long form, where the pair starts) in one sentence."""
    out = []
    for m in _PAREN.finditer(text):
        inner = m.group(1).strip()
        before = text[: m.start()].rstrip()
        if _short_form(inner):
            words = before.split()
            window = " ".join(words[-min(len(inner) + 5, len(inner) * 2) :])
            long = best_long_form(inner, window)
            short = inner
        else:
            # The reverse order: "LSTM (long short-term memory)".
            prev = before.split()[-1] if before.split() else ""
            if not _short_form(prev) or len(inner.split()) > len(prev) + 5:
                continue
            long = best_long_form(prev, inner)
            short = prev
        if not long or len(long) <= len(short) or short.lower() in long.lower().split():
            continue
        if len(long.split()) > min(len(short) + 5, len(short) * 2) or long.split()[0].lower() in NOT_A_TERM:
            continue
        out.append((short, long.strip(" ,;:"), max(0, text.find(long))))
    return out


_CLAUSE_END = re.compile(r"(?<!\bal)(?<!\bet)(?<!e\.g)(?<!i\.e)(?<!\bFig)(?<!\bEq)[.;] (?=[A-Z])")


def clip(text: str, at: int = 0) -> str:
    """The sentence, or the part of it from the clause holding position `at`, within MEANING_CHARS."""
    text = " ".join(text.split())
    if len(text) <= MEANING_CHARS:
        return text
    stops = [m.end() for m in _CLAUSE_END.finditer(text, 0, max(at, 0))]
    start = stops[-1] if stops else 0
    piece = text[start : start + MEANING_CHARS]
    cut = piece.rfind(" ")
    return (piece[:cut] if cut > 0 else piece).rstrip(" ,;:") + "…"


@dataclass
class _Found:
    term: str
    forms: list[str]
    first: int
    meaning: str = ""
    sentence_id: str | None = None
    expansion: str | None = None
    defined: bool = False
    extra: list[str] = field(default_factory=list)


def _usable(term: str) -> bool:
    words = term.split()
    letters = re.sub(r"[^A-Za-z]", "", term)
    return (
        0 < len(words) <= 6
        and _PLAIN.fullmatch(term) is not None
        and words[0].lower() not in NOT_A_TERM
        and not any(w.lower() in _VERBS for w in words)
        and len(letters) >= 3
        and sum(len(w) > 2 for w in words) * 2 >= len(words)
    )


def _key(term: str) -> str:
    """One key for spellings that differ only by case, hyphens or a plural."""
    key = re.sub(r"[\s\-]+", " ", term.lower()).strip()
    return re.sub(r"(?<=[a-z]{3})s$", "", key)


FUNCTION_WORDS = frozenset(
    """the of and is are to we a an in on for with by that this""".split()  # noqa: SIM905
)
DESCRIBES = r",? (?:is|are|was|were|refers to|stands for|denotes|consists of|computes|maps|measures|(?:a|an) )"


def prose(text: str) -> bool:
    """Real sentences, not text that leaked out of a figure or table."""
    tokens = text.split()
    if len(tokens) < 5:
        return False
    wordlike = sum(t.strip(".,;:()\"'").replace("-", "").isalpha() and not t.startswith("<") for t in tokens)
    numeric = sum(any(ch.isdigit() for ch in t) for t in tokens)
    return (
        wordlike >= 0.6 * len(tokens)
        and numeric < 0.3 * len(tokens)
        and any(t.lower() in FUNCTION_WORDS for t in tokens)
    )


def _heading_term(title: str) -> bool:
    words = re.findall(r"[A-Za-z][\w\-]*", title)
    return 1 <= len(words) <= 5 and not any(w.lower() in GENERIC_HEADING for w in words) and _usable(title)


def find_terms(doc: DocModel) -> Glossary:
    sentences: list[Sentence] = [
        s
        for s in doc.sentences
        if not (s.section and SKIP_SECTIONS.search(s.section)) and prose(s.text) and not NOT_PROSE.search(s.text)
    ]
    lowered = [s.text.lower() for s in sentences]
    found: dict[str, _Found] = {}

    def entry(term: str, forms: list[str], at: int) -> _Found:
        key = _key(term)
        if key not in found:
            found[key] = _Found(term=term, forms=forms, first=at)
        else:
            found[key].forms += [f for f in forms if f not in found[key].forms]
        return found[key]

    for n, s in enumerate(sentences):
        for short, long, at in abbreviations(s.text):
            if not _usable(long):
                continue
            e = entry(long[0].upper() + long[1:], [long, short], n)
            if e.expansion is None:
                e.expansion = f"Short for {long}."
                e.extra.append(clip(s.text, at))
                e.sentence_id = e.sentence_id or s.id
        for pattern in DEFINITIONS:
            m = pattern.search(s.text)
            if not m or not _usable(term := m.group("term").strip(" ,")):
                continue
            e = entry(term[0].upper() + term[1:], [term], n)
            if not e.defined:
                e.defined = True
                e.meaning = clip(s.text, m.start())
                e.sentence_id = s.id
            break
        m = DESCRIBED.match(s.text)
        if m and _key(term := m.group("term")) not in found and _usable(term):
            words = term.split()
            count = sum(f" {term} " in f" {t} " for t in lowered)
            if count >= MIN_DESCRIBED_USES and words[-1] not in GENERIC_HEADING and words[0] not in STOP:
                e = entry(term[0].upper() + term[1:], [term], n)
                e.meaning, e.sentence_id, e.defined = clip(s.text), s.id, True
        for m in DATASET.finditer(s.text):
            term = m.group("term")
            if _usable(term) and _key(term) not in found:
                e = entry(term, [term], n)
                e.meaning = clip(s.text, m.start())
                e.sentence_id = s.id

    index = {s.id: n for n, s in enumerate(sentences)}
    # A technical heading names a concept, and its section's first sentence usually explains it.
    for sec in doc.sections:
        firsts = [sid for sid in sec.sentence_ids if sid in index]
        title = sec.title.strip(" .:")
        used = sum(title.lower() in t for t in lowered)
        if sec.level >= 2 and firsts and _heading_term(title) and used >= 2 and _key(title) not in found:
            e = entry(title, [title], index[firsts[0]])
            e.meaning, e.sentence_id = clip(sentences[index[firsts[0]]].text), firsts[0]

    # Names the paper keeps using and describes, such as 'Transformer', 'BLEU' or 'ResNet-50'.
    uses: dict[str, list[int]] = {}
    for n, s in enumerate(sentences):
        for m in NAME.finditer(s.text):
            if m.start() > 0:
                uses.setdefault(m.group(1), []).append(n)
        for m in re.finditer(r"(?<=[a-z,;] )([A-Z][a-z]{3,})\b", s.text):
            uses.setdefault(m.group(1), []).append(n)
    by_form = {_key(f): e for e in found.values() for f in e.forms}
    for name, where in uses.items():
        if len(set(where)) < MIN_NAME_USES or _key(name) in by_form or name.lower() in NOT_A_TERM:
            continue
        if name[1:].islower() and sum(f" {name.lower()} " in t for t in lowered) > len(where):
            continue  # an ordinary word that also starts sentences or titles
        pattern = re.compile(rf"\b{re.escape(name)}\b{DESCRIBES}")
        described = next((sentences[i] for i in sorted(set(where)) if pattern.search(sentences[i].text)), None)
        if described is None:
            continue
        e = entry(name, [name], where[0])
        e.meaning, e.sentence_id = clip(described.text, described.text.find(name)), described.id

    # A definition written with the short form belongs to the long form's entry.
    by_form = {_key(f): e for e in found.values() for f in e.forms}
    for key, e in list(found.items()):
        if e.expansion is None and e.defined:
            target = by_form.get(key)
            if target is not None and target is not e and target.expansion and not target.defined:
                target.meaning, target.sentence_id, target.defined = e.meaning, e.sentence_id, True
                found.pop(key, None)

    terms = []
    for e in sorted(found.values(), key=lambda x: x.first):
        context = e.meaning or (e.extra[0] if e.extra else "")
        meaning = " ".join(p for p in (e.expansion, context) if p)
        if meaning:
            terms.append(TermOut(term=e.term, forms=e.forms[:6], meaning=meaning, sentence_id=e.sentence_id))
    return Glossary(terms=clean_terms(TermsOut(terms=terms[:MAX_TERMS]), doc), model=MODEL)
