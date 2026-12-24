import json
from pathlib import Path

import pytest

from paprish_pipeline.mapanswer import answer_from_map

GRAPH = json.loads((Path(__file__).parents[3] / "fixtures" / "sample-papergraph.v2.json").read_text())


def test_names_the_one_number_asked_for() -> None:
    answer = answer_from_map("What BLEU score did it get on English-French?", GRAPH)
    assert answer is not None
    assert answer.startswith("BLEU: 41.8 on WMT 2014 English-French")
    assert "28.4" not in answer


def test_a_score_on_a_dataset_needs_no_metric_name() -> None:
    answer = answer_from_map("What was the score on WSJ section 23?", GRAPH)
    assert answer is not None
    assert "F1, WSJ only: 91.3 on WSJ section 23" in answer
    assert "F1, semi-supervised: 92.7" in answer


def test_lists_every_match_once_all_their_numbers_are_checked() -> None:
    question = "How long was training?"
    assert answer_from_map(question, GRAPH) is None
    checked = json.loads(json.dumps(GRAPH).replace('"numbers_checked": false', '"numbers_checked": true'))
    answer = answer_from_map(question, checked)
    assert answer is not None
    assert "3.5 days on 8 P100 GPUs" in answer
    assert "12 hours on 8 P100 GPUs" in answer


@pytest.mark.parametrize(
    "question",
    [
        "Why does the BLEU score improve?",
        "How does attention work?",
        "What is the main idea?",
        "Summarise the results",
    ],
)
def test_leaves_other_questions_to_the_model(question: str) -> None:
    assert answer_from_map(question, GRAPH) is None


def test_numbers_the_check_missed_and_blanks_are_left_to_the_model() -> None:
    accuracy = {"name": "Accuracy", "value": 93.4, "unit": "%"}
    unchecked = {"verification": {"status": "partial", "numbers_checked": False}, "metrics": [accuracy]}
    graph = {"nodes": [unchecked, {"metrics": [{"name": "Latency", "value": 0, "unit": "ms"}]}]}
    assert answer_from_map("What is the accuracy?", graph) is None
    assert answer_from_map("What is the latency?", graph) is None
    unchecked["verification"] = {"status": "partial", "numbers_checked": True}
    assert (answer_from_map("What is the accuracy?", graph) or "").startswith("Accuracy: 93.4 %.")


def test_cites_the_sentence_behind_the_number() -> None:
    graph = {
        "nodes": [
            {
                "importance": 0.9,
                "spans": [{"sentence_ids": ["s0040"]}],
                "metrics": [{"name": "Accuracy", "value": 0.913, "unit": "%", "span": {"sentence_ids": ["s0042"]}}],
            },
            {
                "importance": 0.9,
                "verification": {"status": "failed"},
                "metrics": [{"name": "Accuracy", "value": 0.5}],
            },
        ]
    }
    assert answer_from_map("What accuracy did they reach?", graph) == (
        "Accuracy: 0.913 % [s0042].\n\nTaken from the map's numbers, without asking a model."
    )
