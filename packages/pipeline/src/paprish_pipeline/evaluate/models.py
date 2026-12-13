from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

Category = Literal["gist", "method", "numbers", "limits", "prior_work"]
CATEGORIES: tuple[Category, ...] = ("gist", "method", "numbers", "limits", "prior_work")


class QuestionOut(BaseModel):
    question: str
    answer: str = Field(description="Short reference answer, complete on its own")
    evidence: list[str] = Field(description="Sentence ids the answer rests on, e.g. s0042")


class QuestionsOut(BaseModel):
    questions: list[QuestionOut]


class Question(BaseModel):
    id: str
    category: Category
    question: str
    answer: str
    evidence: list[str] = Field(default_factory=list)
    reviewed: bool = Field(default=False, description="A person checked the question and its answer")


class QuestionSet(BaseModel):
    """Fixed per paper so runs compare; a person reviews it to make the golden set."""

    paper_id: str
    title: str
    model: str
    created_at: datetime
    questions: list[Question]


class AnswerOut(BaseModel):
    id: str
    answer: str


class AnswersOut(BaseModel):
    answers: list[AnswerOut]


class GradeOut(BaseModel):
    id: str
    score: float = Field(ge=0, le=1, description="1 right, 0.5 partly right, 0 wrong")
    reason: str = Field(description="One short line")


class GradesOut(BaseModel):
    grades: list[GradeOut]


class Graded(BaseModel):
    id: str
    category: Category
    question: str
    reference: str
    graph_answer: str
    graph_score: float
    text_answer: str
    text_score: float
    reviewed: bool = False


class PaperResult(BaseModel):
    paper_id: str
    title: str
    graph_model: str | None
    questions_from: datetime | None = Field(default=None, description="When the question set was written")
    questions: int
    graph_accuracy: float
    text_accuracy: float
    coverage: float | None = Field(description="None when the full text scored nothing, so there is no ratio")
    reviewed: int = 0
    golden_coverage: float | None = Field(default=None, description="Coverage over the questions a person reviewed")
    by_category: dict[str, float]
    verified_share: float
    glance_words: int
    nodes: int
    items: list[Graded]
