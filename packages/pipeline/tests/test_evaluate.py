from datetime import UTC, datetime
from typing import Any

from papergraph import PaperGraph, PaperMeta
from paprish_llm import StructuredRequest
from paprish_pipeline.evaluate import evaluate_paper, generate_questions, glance_words, render_outline, verified_share
from paprish_pipeline.evaluate.models import Graded, Question, QuestionSet
from paprish_pipeline.extract.run import extract_graph
from paprish_pipeline.extract.spans import sentence_id
from paprish_pipeline.testing import FakeSelector, small_doc, small_paper_answers


async def _quiet(stage: str, percent: float, message: str) -> None:
    pass


async def _graph() -> PaperGraph:
    return await extract_graph(
        small_doc(), PaperMeta(id="p", title="Small Paper"), FakeSelector(small_paper_answers()), _quiet
    )


async def test_outline_shows_what_the_map_holds_and_nothing_else() -> None:
    graph = await _graph()
    text = render_outline(graph)
    assert "A faster sort" in text
    assert "Sorts 40,000 items in 2.5 s" in text
    assert "Metric: time 2.5 s" in text
    assert 'Quote (p. 2): "Our method sorts 40K items in 2.5 seconds."' in text
    assert "This paragraph continues the introduction." not in text
    assert glance_words(graph) == sum(
        len(n.label.split())
        for n in graph.nodes
        if n.id == graph.root_id
        or any(e.source == graph.root_id and e.target == n.id and e.type.value == "contains" for e in graph.edges)
    )
    assert 0 < verified_share(graph) <= 1


async def test_questions_need_real_evidence_and_are_numbered_once() -> None:
    def questions(request: StructuredRequest[Any]) -> dict[str, Any]:
        return {
            "questions": [
                {"question": "How fast is the sort?", "answer": "40K items in 2.5 s", "evidence": ["s0005"]},
                {"question": "How fast is the sort?", "answer": "Duplicate", "evidence": ["s0005"]},
                {"question": "What does it cost?", "answer": "Memory", "evidence": ["s9999"]},
                {"question": "What is the memory cost?", "answer": "Twice the baseline", "evidence": ["s0006"]},
            ]
        }

    qset = await generate_questions(small_doc(), "p", FakeSelector({"QuestionsOut": questions}), per_category=1)
    assert [q.id for q in qset.questions] == ["q01", "q02", "q03", "q04", "q05"]
    assert {q.category for q in qset.questions} == {"gist", "method", "numbers", "limits", "prior_work"}
    assert all(q.question == "How fast is the sort?" for q in qset.questions)


def test_sentence_ids_are_read_however_the_model_writes_them() -> None:
    assert sentence_id("[s0005]") == "s0005"
    assert sentence_id("s5") == "s0005"
    assert sentence_id(" S0005 ") == "s0005"
    assert sentence_id("fig2") == "fig2"


async def test_a_thin_batch_is_asked_once_more() -> None:
    calls: list[str] = []

    def questions(request: StructuredRequest[Any]) -> dict[str, Any]:
        calls.append(request.instructions)
        first = len(calls) % 2 == 1
        evidence = ["s99"] if first else ["[s0005]"]
        return {"questions": [{"question": f"Q{len(calls)}?", "answer": "A", "evidence": evidence}]}

    qset = await generate_questions(small_doc(), "p", FakeSelector({"QuestionsOut": questions}), per_category=2)
    assert len(qset.questions) == 5
    assert all(q.evidence == ["s0005"] for q in qset.questions)
    assert len(calls) == 10


async def test_coverage_is_map_accuracy_over_full_text_accuracy() -> None:
    graph = await _graph()
    qset = QuestionSet(
        paper_id="p",
        title="Small Paper",
        model="fake",
        created_at=datetime(2026, 12, 12, tzinfo=UTC),
        questions=[
            Question(
                id="q01", category="numbers", question="How fast?", answer="2.5 s", evidence=["s0005"], reviewed=True
            ),
            Question(id="q02", category="limits", question="Memory?", answer="Twice", evidence=["s0006"]),
        ],
    )

    def answers(request: StructuredRequest[Any]) -> dict[str, Any]:
        from_map = request.document is not None and request.document.startswith("TITLE: Small Paper\n\n-")
        second = "Not stated" if from_map else "Twice the memory"
        return {"answers": [{"id": "q01", "answer": "2.5 s"}, {"id": "q02", "answer": second}]}

    # The grader is generous; "Not stated" still earns nothing.
    grades = {"grades": [{"id": "q01", "score": 1, "reason": "same"}, {"id": "q02", "score": 1, "reason": "same"}]}
    result = await evaluate_paper(
        small_doc(), graph, qset, FakeSelector({"AnswersOut": answers, "GradesOut": grades}), "fake"
    )
    assert result.text_accuracy == 1
    assert result.graph_accuracy == 0.5
    assert result.coverage == 0.5
    assert result.by_category == {"numbers": 1.0, "limits": 0.0}
    assert (result.reviewed, result.golden_coverage) == (1, 1.0)


async def test_answers_and_grades_the_model_left_out_are_asked_for_again() -> None:
    graph = await _graph()
    qs = [Question(id=f"q0{i}", category="numbers", question=f"Q{i}?", answer="A") for i in (1, 2, 3)]
    qset = QuestionSet(
        paper_id="p", title="Small Paper", model="fake", created_at=datetime(2026, 12, 12, tzinfo=UTC), questions=qs
    )
    answer_asks: list[str] = []
    grade_asks: list[str] = []

    def answers(request: StructuredRequest[Any]) -> dict[str, Any]:
        answer_asks.append(request.instructions)
        first = next(line.split(":")[0] for line in request.instructions.splitlines() if line.startswith("q0"))
        return {"answers": [{"id": first, "answer": "A"}]}

    def grades(request: StructuredRequest[Any]) -> dict[str, Any]:
        grade_asks.append(request.instructions)
        ids = [line for line in request.instructions.splitlines() if line.startswith("q0")]
        return {"grades": [{"id": ids[0], "score": 1, "reason": "same"}, {"id": "q99", "score": 1, "reason": "stray"}]}

    result = await evaluate_paper(
        small_doc(), graph, qset, FakeSelector({"AnswersOut": answers, "GradesOut": grades}), "fake"
    )
    assert [i.text_answer for i in result.items] == ["A", "A", "A"]
    assert [i.text_score for i in result.items] == [1, 1, 1]
    assert len(answer_asks) == 6
    # Map and text are answered side by side; once answered, a question is not asked again.
    assert [sum(f"q0{i}:" in a for a in answer_asks) for i in (1, 2, 3)] == [2, 4, 6]
    assert len(grade_asks) == 6


async def test_coverage_is_not_a_number_when_the_full_text_scored_nothing() -> None:
    graph = await _graph()
    qs = [Question(id="q01", category="gist", question="Q?", answer="A")]
    qset = QuestionSet(
        paper_id="p", title="Small Paper", model="fake", created_at=datetime(2026, 12, 12, tzinfo=UTC), questions=qs
    )
    selector = FakeSelector({"AnswersOut": {"answers": []}, "GradesOut": {"grades": []}})
    result = await evaluate_paper(small_doc(), graph, qset, selector, "fake")
    assert (result.text_accuracy, result.graph_accuracy, result.coverage) == (0, 0, None)


async def test_full_text_grades_are_reused_only_while_every_question_is_unchanged() -> None:
    graph = await _graph()
    qs = [Question(id="q01", category="numbers", question="How fast?", answer="2.5 s")]
    qset = QuestionSet(
        paper_id="p", title="Small Paper", model="fake", created_at=datetime(2026, 12, 12, tzinfo=UTC), questions=qs
    )
    earlier = Graded(
        id="q01",
        category="numbers",
        question="How fast?",
        reference="2.5 s",
        graph_answer="Not stated",
        graph_score=0,
        text_answer="2.5 seconds",
        text_score=1,
    )
    asked: list[bool] = []

    def answers(request: StructuredRequest[Any]) -> dict[str, Any]:
        asked.append(request.document is not None and request.document.startswith("TITLE: Small Paper\n\n-"))
        return {"answers": [{"id": "q01", "answer": "2.5 s"}]}

    grades = {"grades": [{"id": "q01", "score": 1, "reason": "ok"}]}
    selector = FakeSelector({"AnswersOut": answers, "GradesOut": grades})
    result = await evaluate_paper(small_doc(), graph, qset, selector, "fake", {"q01": earlier})
    assert asked == [True]
    assert (result.items[0].text_answer, result.coverage) == ("2.5 seconds", 1.0)

    edited = earlier.model_copy(update={"reference": "3 s"})
    asked.clear()
    await evaluate_paper(small_doc(), graph, qset, selector, "fake", {"q01": edited})
    assert sorted(asked) == [False, True]
