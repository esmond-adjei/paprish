import json
from datetime import UTC, datetime
from pathlib import Path

import pytest

from paprish_api import evaluate
from paprish_api.evaluate import drops, full_text_grades, last_report, report_markdown, review_question
from paprish_pipeline.evaluate import PaperResult
from paprish_pipeline.evaluate.models import Graded, Question, QuestionSet

STARTED = datetime(2026, 12, 12, 9, 0, tzinfo=UTC)


def _result(pid: str, coverage: float, verified: float = 0.9, reviewed: bool = False) -> PaperResult:
    item = Graded(
        id="q01",
        category="numbers",
        question="How fast?",
        reference="2.5 s.",
        graph_answer="Not stated",
        graph_score=0.0,
        text_answer="2.5 s",
        text_score=1.0,
        reviewed=reviewed,
    )
    return PaperResult(
        paper_id=pid,
        title=f"Paper {pid}",
        graph_model="local:m",
        questions_from=STARTED,
        questions=10,
        graph_accuracy=coverage * 0.9,
        text_accuracy=0.9,
        coverage=coverage,
        reviewed=int(reviewed),
        by_category={"numbers": 0.5},
        verified_share=verified,
        glance_words=40,
        nodes=50,
        items=[item],
    )


def test_a_kind_a_paper_has_no_questions_of_reads_n_a_not_zero() -> None:
    md = report_markdown([_result("a", 0.9)], "local:m", STARTED)
    assert "| numbers |" in md
    assert "gist" not in md.split("## Coverage by kind")[1].split("##")[0]
    md = report_markdown([_result("a", 0.9), _result("b", 0.8)], "local:m", STARTED)
    assert "Expected: 2.5 s. Map: Not stated" in md


def test_falls_since_the_last_report_are_named() -> None:
    before = [_result("a", 0.9, verified=0.95), _result("b", 0.8)]
    now = [_result("a", 0.5, verified=0.9), _result("b", 0.81)]
    fell = drops(now, before)
    assert fell == [
        "Pipeline coverage fell from 0.85 to 0.66.",
        "Paper a: coverage fell from 0.90 to 0.50.",
        "Paper a: verified fell from 95% to 90%.",
    ]
    md = report_markdown(now, "local:m", STARTED, ("2026-12-11-0900", before))
    assert "Against the last report (2026-12-11-0900)" in md
    assert "- **Paper a: coverage fell from 0.90 to 0.50.**" in md
    # On 10 questions two grades are worth about 0.22, so a 0.15 move is noise.
    assert drops([_result("b", 0.65)], [_result("b", 0.8)]) == []
    assert "nothing fell" in report_markdown(before, "local:m", STARTED, ("x", before))
    fresh = [r.model_copy(update={"questions_from": datetime(2026, 12, 13, tzinfo=UTC)}) for r in now]
    assert drops(fresh, before) == []


def test_the_golden_set_is_reported_once_questions_are_reviewed() -> None:
    assert "Run `make eval-review`" in report_markdown([_result("a", 0.9)], "local:m", STARTED)
    md = report_markdown([_result("a", 0.9, reviewed=True)], "local:m", STARTED)
    assert "Golden set: 1 of 10 questions reviewed by a person, coverage 0.00." in md


def test_reviewing_keeps_edits_or_drops_a_question() -> None:
    q = Question(id="q01", category="numbers", question="How fast?", answer="2.5 s", evidence=["s0005"])
    replies = iter(["a", "2.5 seconds", "k"])
    kept = review_question(q, ["It sorts in 2.5 s."], lambda _: next(replies))
    assert kept is not None
    assert kept.reviewed
    assert kept.answer == "2.5 seconds"
    assert review_question(q, [], lambda _: "d") is None
    skipped = review_question(q, [], lambda _: "s")
    assert skipped is not None
    assert not skipped.reviewed


def test_a_fresh_run_compares_with_saved_maps_and_reuses_the_same_judges_full_text_grades(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(evaluate, "ROOT", tmp_path)
    (tmp_path / "reports").mkdir()

    def write(stem: str, judge: str) -> None:
        papers = [_result("a", 0.8).model_dump(mode="json")]
        (tmp_path / "reports" / f"{stem}.json").write_text(json.dumps({"judge": judge, "papers": papers}))

    write("2026-12-12-0900", "local:m")
    write("2026-12-12-1000", "local:other")
    write("2026-12-12-1100-fresh", "local:m")
    newest = last_report("2026-12-12-1200")
    same_judge = last_report("2026-12-12-1200", "local:m")
    assert newest is not None
    assert same_judge is not None
    assert (newest[0], same_judge[0]) == ("2026-12-12-1000", "2026-12-12-0900")

    question = Question(id="q01", category="numbers", question="How fast?", answer="2.5 s.")
    qset = QuestionSet(paper_id="a", title="Paper a", model="local:m", created_at=STARTED, questions=[question])
    assert full_text_grades(same_judge, qset)["q01"].text_answer == "2.5 s"
    rewritten = qset.model_copy(update={"created_at": datetime(2026, 12, 13, tzinfo=UTC)})
    assert full_text_grades(same_judge, rewritten) == {}

    md = report_markdown([_result("a", 0.9)], "local:m", STARTED, fresh=True)
    assert "built fresh by the working pipeline" in md
