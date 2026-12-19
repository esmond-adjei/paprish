from pathlib import Path

import pytest

from paprish_pipeline.extract.build import numbers_in
from paprish_pipeline.rules.nli import MODEL_FOLDER, load
from paprish_pipeline.rules.text import Idf
from paprish_pipeline.rules.verify import VERIFIED_SCORE, check

QUOTE = "Our method sorts 40K items in 2.5 seconds. It needs twice the memory of the baseline."
IDF = Idf([QUOTE, "Sorting is slow in practice.", "How can sorting be made faster?"])


def _check(label: str, summary: str = "") -> tuple[float | None, str, bool]:
    c = check(label, summary, QUOTE, IDF)
    return c.score, c.note, c.flagged


def test_points_in_the_quote_own_words_are_verified() -> None:
    assert _check("Sorts 40,000 items in 2.5 s")[0] == VERIFIED_SCORE


@pytest.mark.parametrize(
    ("label", "summary", "missing"),
    [
        ("Sorts 50,000 items in 2.5 s", "", "50000"),
        ("Sorts items quickly", "Measured as 3.5 s on one machine.", "3.5"),
        ("Uses half the memory", "", "0.5"),
    ],
)
def test_numbers_missing_from_the_quote_make_a_point_partial(label: str, summary: str, missing: str) -> None:
    score, note, _ = _check(label, summary)
    assert score is not None
    assert score < VERIFIED_SCORE
    assert note == f"Not in the cited text: {missing}"


def test_numbers_glued_to_their_unit_are_read() -> None:
    assert {25.0, 2.0} <= numbers_in("a 25cm 2 PV tile")
    assert 1.2 in numbers_in("about 1.2mW of power")
    assert numbers_in("5 Mbps") == {5.0}


def test_theorem_numbers_and_counting_words_are_not_claims() -> None:
    assert _check("By Theorem 9.6 it sorts items", "These three properties hold.")[1] == ""


@pytest.mark.parametrize(
    "label", ["It never sorts items", "Sorts items slower than the baseline", "Always sorts items"]
)
def test_a_turned_or_stronger_claim_goes_to_a_judge(label: str) -> None:
    assert _check(label)[0] is None


def test_shared_words_alone_do_not_verify_a_comparison() -> None:
    score, _, flagged = _check("Uses less memory than the baseline")
    assert score is None
    assert not flagged


MODEL = Path(__file__).parents[3] / "data" / "models" / MODEL_FOLDER


@pytest.mark.skipif(not (MODEL / "model.onnx").exists(), reason="run 'make models' to fetch the entailment model")
def test_the_entailment_model_scores_what_follows_and_what_does_not() -> None:
    entail = load(MODEL)
    assert entail is not None
    (yes, _), (no, against) = entail([(QUOTE, "Sorts 40,000 items in 2.5 s"), (QUOTE, "It sorts nothing at all")])
    assert yes > 0.9
    assert no < 0.1
    assert against > 0.5
