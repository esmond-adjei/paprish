"""Coverage, faithfulness and glance budget for one paper's map (SPEC section 8)."""

import asyncio
from datetime import UTC, datetime

import structlog
from pydantic import BaseModel

from papergraph import DocModel, PaperGraph
from paprish_llm import ModelSelector, Stage, StructuredRequest
from paprish_pipeline.evaluate.models import (
    CATEGORIES,
    AnswersOut,
    Category,
    Graded,
    GradesOut,
    PaperResult,
    Question,
    QuestionSet,
    QuestionsOut,
)
from paprish_pipeline.evaluate.outline import glance_words, render_outline, verified_share
from paprish_pipeline.extract.render import render_document
from paprish_pipeline.extract.spans import Spans
from paprish_pipeline.prompts import prompt

log = structlog.get_logger()

FOCUS: dict[Category, str] = {
    "gist": "the main claim, the problem the paper tackles, its answer, and why it matters.",
    "method": "how the method works: its parts, steps, design choices and training setup.",
    "numbers": "the key numbers: results, datasets, sizes, settings and costs. Every answer contains a number.",
    "limits": "limitations, failure cases, trade-offs, and what the authors leave for future work.",
    "prior_work": "the earlier work the paper builds on, compares against or departs from, and how it differs.",
}
PER_CATEGORY = 8
GRADE_BATCH = 20
# A local model sometimes returns one item where a list was asked for; asking again for the rest fixes it.
ASK_AGAIN = 2
NOT_STATED = "Not stated"


async def _ask[T: BaseModel](
    selector: ModelSelector, instructions: str, output: type[T], document: str | None
) -> tuple[T, str]:
    provider, spec = selector.for_stage(Stage.EVAL)
    result = await provider.structured(
        StructuredRequest(instructions=instructions, output=output, document=document), spec
    )
    return result.output, result.served_by


async def generate_questions(
    doc: DocModel, paper_id: str, selector: ModelSelector, per_category: int = PER_CATEGORY, title: str | None = None
) -> QuestionSet:
    document = render_document(doc)
    spans = Spans(doc)
    gate = asyncio.Semaphore(2)
    served = ""

    async def ask(category: Category) -> list[Question]:
        nonlocal served
        async with gate:
            out, served = await _ask(
                selector,
                prompt("eval_questions").format(count=per_category, focus=FOCUS[category]),
                QuestionsOut,
                document,
            )
        kept = [
            Question(
                id="",
                category=category,
                question=q.question.strip(),
                answer=q.answer.strip(),
                evidence=spans.valid(q.evidence),
            )
            for q in out.questions
        ]
        kept = [q for q in kept if q.question and q.answer and q.evidence]
        log.info("eval questions", category=category, asked=len(out.questions), kept=len(kept))
        return kept

    async def batch(category: Category) -> list[Question]:
        unique: list[Question] = []
        seen: set[str] = set()
        for _ in range(1 + ASK_AGAIN):
            for q in await ask(category):
                key = q.question.lower()
                if key not in seen:
                    seen.add(key)
                    unique.append(q)
            if len(unique) * 2 >= per_category:
                break
        return unique[:per_category]

    batches = await asyncio.gather(*(batch(c) for c in CATEGORIES))
    questions = [q for b in batches for q in b]
    for i, q in enumerate(questions, 1):
        q.id = f"q{i:02d}"
    return QuestionSet(
        paper_id=paper_id,
        title=title or doc.title or paper_id,
        model=served,
        created_at=datetime.now(UTC),
        questions=questions,
    )


async def answer(selector: ModelSelector, material: str, questions: list[Question]) -> dict[str, str]:
    got: dict[str, str] = {}
    for _ in range(1 + ASK_AGAIN):
        missing = [q for q in questions if not got.get(q.id)]
        if not missing:
            break
        listing = "\n".join(f"{q.id}: {q.question}" for q in missing)
        out, _ = await _ask(selector, prompt("eval_answer").format(questions=listing), AnswersOut, material)
        got |= {a.id: a.answer.strip() for a in out.answers if a.answer.strip()}
    return {q.id: got.get(q.id) or NOT_STATED for q in questions}


async def grade(selector: ModelSelector, questions: list[Question], answers: dict[str, str]) -> dict[str, float]:
    scores: dict[str, float] = {}
    for start in range(0, len(questions), GRADE_BATCH):
        for _ in range(1 + ASK_AGAIN):
            chunk = [q for q in questions[start : start + GRADE_BATCH] if q.id not in scores]
            if not chunk:
                break
            items = "\n\n".join(
                f"{q.id}\nQuestion: {q.question}\nReference: {q.answer}\nCandidate: {answers[q.id]}" for q in chunk
            )
            out, _ = await _ask(selector, prompt("eval_grade").format(items=items), GradesOut, None)
            asked = {q.id for q in chunk}
            scores.update({g.id: round(g.score * 2) / 2 for g in out.grades if g.id in asked})
    # "Not stated" is never credit, whatever the grader says.
    return {
        q.id: 0.0 if answers[q.id].strip().rstrip(".").lower() == NOT_STATED.lower() else scores.get(q.id, 0.0)
        for q in questions
    }


async def evaluate_paper(
    doc: DocModel,
    graph: PaperGraph,
    qset: QuestionSet,
    selector: ModelSelector,
    graph_model: str | None,
    text_known: dict[str, Graded] | None = None,
) -> PaperResult:
    """`text_known` holds earlier full-text grades; reused when every question is unchanged, as the text is."""
    qs = qset.questions
    known = text_known or {}
    reuse = all(q.id in known and known[q.id].question == q.question and known[q.id].reference == q.answer for q in qs)
    if reuse:
        from_graph = await answer(selector, render_outline(graph), qs)
        graph_scores = await grade(selector, qs, from_graph)
        from_text = {q.id: known[q.id].text_answer for q in qs}
        text_scores = {q.id: known[q.id].text_score for q in qs}
    else:
        from_graph, from_text = await asyncio.gather(
            answer(selector, render_outline(graph), qs), answer(selector, render_document(doc), qs)
        )
        graph_scores, text_scores = await asyncio.gather(
            grade(selector, qs, from_graph), grade(selector, qs, from_text)
        )
    items = [
        Graded(
            id=q.id,
            category=q.category,
            question=q.question,
            reference=q.answer,
            graph_answer=from_graph[q.id],
            graph_score=graph_scores[q.id],
            text_answer=from_text[q.id],
            text_score=text_scores[q.id],
            reviewed=q.reviewed,
        )
        for q in qs
    ]
    g = sum(i.graph_score for i in items)
    t = sum(i.text_score for i in items)
    by_category: dict[str, float] = {}
    for c in CATEGORIES:
        mine = [i for i in items if i.category == c]
        tc = sum(i.text_score for i in mine)
        if mine and tc:
            by_category[c] = round(sum(i.graph_score for i in mine) / tc, 3)
    golden = [i for i in items if i.reviewed]
    golden_text = sum(i.text_score for i in golden)
    n = max(1, len(items))
    return PaperResult(
        paper_id=qset.paper_id,
        title=qset.title,
        graph_model=graph_model,
        questions_from=qset.created_at,
        questions=len(items),
        graph_accuracy=round(g / n, 3),
        text_accuracy=round(t / n, 3),
        coverage=round(g / t, 3) if t else None,
        reviewed=len(golden),
        golden_coverage=round(sum(i.graph_score for i in golden) / golden_text, 3) if golden_text else None,
        by_category=by_category,
        verified_share=round(verified_share(graph), 3),
        glance_words=glance_words(graph),
        nodes=len(graph.nodes),
        items=items,
    )
