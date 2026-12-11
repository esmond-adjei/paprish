from paprish_pipeline.extract.models import TermOut, TermsOut
from paprish_pipeline.extract.terms import clean_terms, extract_terms
from paprish_pipeline.testing import FakeSelector, small_doc, small_paper_answers


def _clean(*terms: TermOut) -> list[tuple[str, list[str], str | None]]:
    return [(t.term, t.forms, t.sentence_id) for t in clean_terms(TermsOut(terms=list(terms)), small_doc())]


def test_keeps_only_spellings_printed_in_the_paper() -> None:
    assert _clean(
        TermOut(term="Sorting  method", forms=["sorting method", "SM"], meaning="m", sentence_id="[s0001]"),
        TermOut(term="Quicksort", forms=["quicksort"], meaning="m"),
        TermOut(term="sort", forms=["ort"], meaning="m", sentence_id="s9999"),
    ) == [("Sorting method", ["Sorting method"], "s0001"), ("sort", ["sort"], None)]


def test_drops_repeats_sentences_and_empty_meanings() -> None:
    assert _clean(
        TermOut(term="baseline", meaning="m"),
        TermOut(term="Baseline", meaning="again"),
        TermOut(term="It needs twice the memory of the baseline", meaning="m"),
        TermOut(term="memory", meaning="  "),
    ) == [("baseline", ["baseline"], None)]


async def test_extract_records_the_model() -> None:
    found = await extract_terms(small_doc(), FakeSelector(small_paper_answers()))
    assert ([t.term for t in found.terms], found.model) == (["Sorting"], "fake")
