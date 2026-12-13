from paprish_pipeline.rules.references import aliases, judge_references
from paprish_pipeline.testing import text_doc

TITLES = ["Recurrent models are slow", "An encoder for text", "ByteNet for translation", "Recurrent models for text"]


def _doc() -> object:
    return text_doc(
        [
            ("1 Introduction", ["Recurrent models [1] read one word at a time, which makes them slow."]),
            ("2 Related Work", ["Unlike [4], we avoid recurrence entirely and read the whole text at once."]),
            (
                "3 Method",
                [
                    "We adopt the encoder of [2] and keep its layer sizes for every experiment.",
                    "We follow [2] for the training schedule and the warm-up steps.",
                ],
            ),
            (
                "4 Results",
                [
                    "Our model outperforms ByteNet [3] by two points on the test set.",
                    "ByteNet is slower than our model on long inputs.",
                ],
            ),
        ],
        [{"id": f"b{i}", "title": t} for i, t in enumerate(TITLES)],
    )


def test_names_come_from_the_words_before_a_citation() -> None:
    assert aliases(_doc()) == {"b2": {"ByteNet"}}  # type: ignore[arg-type]


def test_roles_follow_where_and_how_a_work_is_cited() -> None:
    judged = {j.bib_id: j for j in judge_references(_doc())}  # type: ignore[arg-type]
    assert {b: j.role for b, j in judged.items()} == {
        "b0": "background",
        "b1": "builds_on",
        "b2": "compared_with",
        "b3": "departs_from",
    }
    assert judged["b1"].importance > judged["b0"].importance
    assert judged["b1"].note == "Work the paper builds on. Cited 2 times, in the method."
    assert judged["b0"].theme == judged["b3"].theme == "Recurrent models"
    assert judged["b2"].theme == "Baselines"


def test_a_work_attaches_to_the_point_that_quotes_its_citing_sentence() -> None:
    topics = {"m1": ("Encoder", {"s0003"}), "r1": ("Faster than ByteNet", set())}
    judged = {j.bib_id: j for j in judge_references(_doc(), topics)}  # type: ignore[arg-type]
    assert judged["b1"].relates_to == "m1"
