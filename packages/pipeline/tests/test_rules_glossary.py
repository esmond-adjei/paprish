from paprish_pipeline.rules.glossary import abbreviations, best_long_form, clip, find_terms, prose
from paprish_pipeline.testing import text_doc


def test_long_forms_match_the_short_form_letters() -> None:
    assert best_long_form("LSTM", "networks such as long short-term memory") == "long short-term memory"
    assert best_long_form("HMM", "a hidden Markov model") == "hidden Markov model"
    assert best_long_form("XYZ", "nothing here") is None


def test_abbreviations_in_either_order_and_not_citations() -> None:
    assert abbreviations("We train on the Wall Street Journal (WSJ) portion.") == [("WSJ", "Wall Street Journal", 16)]
    assert [a[:2] for a in abbreviations("Cells use LSTM (long short-term memory) gates.")] == [
        ("LSTM", "long short-term memory")
    ]
    assert abbreviations("As shown before (2017) in panel (a) and (Table 2) and (see [3]).") == []


def test_clip_starts_at_the_clause_and_skips_abbreviation_dots() -> None:
    text = "First part ends here. " + "Janner et al. (2022) used a " + "word " * 60 + "end."
    clipped = clip(text, text.find("used"))
    assert clipped.startswith("Janner et al. (2022) used")
    assert clipped.endswith("…")
    assert len(clipped) <= 241


def test_prose_rejects_text_from_tables() -> None:
    assert prose("We train the model for ten epochs on one machine.")
    assert not prose("IBC LSTM-GMM 0.84 0.14 0.19 0.24 0.25 0.53")


def test_terms_come_with_the_paper_own_words() -> None:
    doc = text_doc(
        [
            ("Abstract", ["We study a hidden Markov model (HMM) for tagging words in long running text."]),
            (
                "2 Method",
                [
                    "We define the tag budget as the number of tags the tagger may emit per sentence.",
                    "The Viterbi decoder is an algorithm that finds the best path through the lattice.",
                    "We call this variant Lazy Viterbi in what follows here.",
                ],
            ),
            (
                "2.1 Beam Pruning",
                [
                    "Beam pruning keeps only the best partial paths at every step of the search.",
                    "With beam pruning the decoder runs four times faster on the test data.",
                ],
            ),
            ("3 Results", ["We report results on the Penn Treebank dataset with the usual split of the data."]),
            ("References", ["A hidden thing (AHT) that the references mention once in passing."]),
        ]
    )
    found = {t.term: t for t in find_terms(doc).terms}
    assert set(found) == {
        "Hidden Markov model",
        "Tag budget",
        "Viterbi decoder",
        "Lazy Viterbi",
        "Beam Pruning",
        "Penn Treebank",
    }
    assert found["Hidden Markov model"].forms == ["Hidden Markov model", "HMM"]
    assert found["Hidden Markov model"].meaning.startswith("Short for hidden Markov model. We study")
    assert (
        found["Tag budget"].meaning
        == "We define the tag budget as the number of tags the tagger may emit per sentence."
    )
    assert found["Beam Pruning"].sentence_id == "s0005"
    assert find_terms(doc).model == "rules"
