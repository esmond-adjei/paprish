"""Words, stems and weights shared by the rule-based stages."""

import math
import re
from collections import Counter
from collections.abc import Iterable

WORD = re.compile(r"[A-Za-z][A-Za-z0-9\-']*|\d+(?:\.\d+)?")

STOP = frozenset(
    """a about above after again against all also although am an and any are as at be because been before being
    below between both but by can could did do does doing down during each either et few for from further had
    has have having he her here hers him his how however i if in into is it its itself just less like may me
    might more most much must my neither no nor not now of off on once one only or other our ours out over own
    per rather same she should since so some such than that the their theirs them then there these they this
    those though through thus to too two under until up upon us very via was we were what when where whether
    which while who whom why will with within without would yet you your al use used using paper section figure
    table fig show shows shown""".split()  # noqa: SIM905
)


def words(text: str) -> list[str]:
    return [w.lower() for w in WORD.findall(text)]


def stem(word: str) -> str:
    """A light suffix strip, enough to match 'attention'/'attentions' and 'trained'/'training'."""
    w = word.lower()
    for suffix in ("ations", "ation", "ings", "ing", "ies", "ied", "es", "ed", "ly", "s"):
        if len(w) > len(suffix) + 3 and w.endswith(suffix):
            return w[: -len(suffix)] + ("y" if suffix in ("ies", "ied") else "")
    return w


def content(text: str) -> list[str]:
    """Stems of the words that carry meaning."""
    return [stem(w) for w in words(text) if w not in STOP and len(w) > 1 and not w.replace(".", "").isdigit()]


class Idf:
    """Inverse document frequency over a paper's sentences, so rare words weigh more than common ones."""

    def __init__(self, texts: Iterable[str]) -> None:
        df: Counter[str] = Counter()
        n = 0
        for t in texts:
            n += 1
            df.update(set(content(t)))
        self.n = max(n, 1)
        self.df = df

    def __call__(self, term: str) -> float:
        return math.log((self.n + 1) / (self.df.get(term, 0) + 0.5))
