"""What each extraction stage asks the model for. Small on purpose: code builds the PaperGraph from these."""

from typing import Literal

from pydantic import BaseModel, Field

CandidateType = Literal["question", "claim", "method", "result", "limitation", "definition", "figure"]
RelationType = Literal["supports", "contradicts", "mitigates", "builds_on", "illustrates"]
RefRole = Literal["builds_on", "departs_from", "compared_with", "background"]


class MetricOut(BaseModel):
    name: str
    value: float
    unit: str | None = None
    dataset: str | None = None
    higher_is_better: bool | None = None
    baseline_name: str | None = None
    baseline_value: float | None = None
    sentence_id: str | None = None


class Candidate(BaseModel):
    type: CandidateType
    label: str
    summary: str
    sentence_ids: list[str] = Field(min_length=1, max_length=4)
    importance: float = Field(ge=0, le=1)
    contribution: bool = False
    metrics: list[MetricOut] = Field(default_factory=list)
    figure_ref: str | None = None


class SectionOut(BaseModel):
    candidates: list[Candidate] = Field(max_length=14)


class TermOut(BaseModel):
    term: str
    forms: list[str] = Field(default_factory=list, max_length=6)
    meaning: str
    sentence_id: str | None = None


class TermsOut(BaseModel):
    terms: list[TermOut] = Field(max_length=60)


class Lead(BaseModel):
    label: str
    summary: str
    sentence_ids: list[str] = Field(min_length=1, max_length=4)


class Topic(BaseModel):
    id: str = Field(description="t1, t2 and so on")
    label: str
    parent: str = Field(default="root", description="root, or the id of the topic this one sits inside")


class Placement(BaseModel):
    id: str
    parent: str = Field(description="A topic id, another candidate id, or root")
    importance: float = Field(ge=0, le=1)
    contribution: bool = False


class Merge(BaseModel):
    keep: str
    drop: list[str]


class Relation(BaseModel):
    source: str
    target: str
    type: RelationType
    rationale: str = ""


class SynthesisOut(BaseModel):
    gist: Lead
    question: Lead
    topics: list[Topic]
    placements: list[Placement]
    merges: list[Merge] = Field(default_factory=list)
    relations: list[Relation] = Field(default_factory=list)


class Group(BaseModel):
    label: str
    members: list[str] = Field(description="Ids from the list")


class GroupsOut(BaseModel):
    groups: list[Group]


class RefJudgement(BaseModel):
    bib_id: str
    role: RefRole
    theme: str
    importance: float = Field(ge=0, le=1)
    relates_to: str | None = None
    note: str = ""


class ReferencesOut(BaseModel):
    references: list[RefJudgement]


class Support(BaseModel):
    id: str
    support: float = Field(ge=0, le=1)
    note: str = ""


class VerifyOut(BaseModel):
    items: list[Support]
