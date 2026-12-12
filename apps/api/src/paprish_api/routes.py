"""Library, reader and job routes."""

from collections.abc import AsyncIterator
from typing import Annotated, Any

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile, status
from fastapi.responses import FileResponse
from fastapi.sse import EventSourceResponse

from papergraph import (
    Annotation,
    AnnotationIn,
    AnnotationPatch,
    ArxivRequest,
    BuildRequest,
    DocModel,
    Glossary,
    JobEvent,
    MapVersion,
    PaperCreated,
    PaperPatch,
    PaperRecord,
)
from paprish_api.folder_paths import clean
from paprish_api.library import Library
from paprish_llm import LLMError
from paprish_pipeline.arxiv import ArxivError
from paprish_pipeline.pdf import PdfError

router = APIRouter(tags=["library"])

MAX_UPLOAD = 100 * 1024 * 1024


def get_library(request: Request) -> Library:
    library: Library | None = getattr(request.app.state, "library", None)
    if library is None:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "The library database is not available")
    return library


Lib = Annotated[Library, Depends(get_library)]


async def _paper(library: Library, paper_id: str) -> PaperRecord:
    paper = await library.get(paper_id)
    if paper is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such paper")
    return paper


async def _existing(library: Lib, paper_id: str) -> PaperRecord:
    return await _paper(library, paper_id)


# A 404 must be raised before a streaming response starts, so the stream takes the paper as a dependency.
Existing = Annotated[PaperRecord, Depends(_existing)]


@router.get("/papers")
async def list_papers(library: Lib, q: str | None = None) -> list[PaperRecord]:
    return await library.papers(q)


@router.post("/papers", status_code=status.HTTP_201_CREATED)
async def upload_paper(library: Lib, file: Annotated[UploadFile, File()]) -> PaperCreated:
    data = await file.read(MAX_UPLOAD + 1)
    if len(data) > MAX_UPLOAD:
        raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, "PDFs up to 100 MB are supported")
    try:
        return await library.add_upload(data, file.filename)
    except PdfError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc


@router.post("/papers/arxiv", status_code=status.HTTP_201_CREATED)
async def add_arxiv(library: Lib, body: ArxivRequest) -> PaperCreated:
    try:
        return await library.add_arxiv(body.url)
    except ArxivError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc


@router.get("/papers/{paper_id}")
async def get_paper(library: Lib, paper_id: str) -> PaperRecord:
    return await _paper(library, paper_id)


@router.patch("/papers/{paper_id}")
async def patch_paper(library: Lib, paper_id: str, body: PaperPatch) -> PaperRecord:
    """Renames the paper or moves it between folders."""
    await _paper(library, paper_id)
    if body.title is not None:
        await library.store.update(paper_id, title=body.title.strip() or "Untitled paper")
    if body.collections is not None:
        await library.store.update(paper_id, collections=list(dict.fromkeys(clean(c) for c in body.collections)))
    return await _paper(library, paper_id)


@router.delete("/papers/{paper_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_paper(library: Lib, paper_id: str) -> None:
    """Stops the paper's job first when one is running."""
    await _paper(library, paper_id)
    await library.delete(paper_id)


@router.post("/papers/{paper_id}/cancel")
async def cancel_paper(library: Lib, paper_id: str) -> PaperRecord:
    await _paper(library, paper_id)
    await library.cancel(paper_id)
    return await _paper(library, paper_id)


@router.get("/papers/{paper_id}/versions")
async def list_versions(library: Lib, paper_id: str) -> list[MapVersion]:
    await _paper(library, paper_id)
    return await library.store.versions(paper_id)


@router.post("/papers/{paper_id}/retry")
async def retry_paper(library: Lib, paper_id: str) -> PaperCreated:
    job_id = library.retry(await _paper(library, paper_id))
    return PaperCreated(paper=await _paper(library, paper_id), job_id=job_id)


@router.post("/papers/{paper_id}/extract")
async def build_map(library: Lib, paper_id: str) -> PaperCreated:
    """Builds the paper's map with the model; an existing map is kept as an earlier version."""
    paper = await _paper(library, paper_id)
    if paper.source == "sample":
        raise HTTPException(status.HTTP_409_CONFLICT, "The sample paper keeps its hand-built map")
    job_id = library.start(paper_id, build_map=True)
    return PaperCreated(paper=await _paper(library, paper_id), job_id=job_id)


@router.post("/papers/build")
async def build_maps(library: Lib, body: BuildRequest) -> list[PaperRecord]:
    """Queues map builds for several papers; they run one after another."""
    return await library.build_maps(body.ids)


@router.get("/papers/{paper_id}/pdf", response_class=FileResponse)
async def get_pdf(library: Lib, paper_id: str) -> FileResponse:
    await _paper(library, paper_id)
    path = library.store.pdf_path(paper_id)
    if not path.exists():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "The PDF is not downloaded yet")
    return FileResponse(path, media_type="application/pdf", headers={"Cache-Control": "private, max-age=3600"})


@router.get("/papers/{paper_id}/document")
async def get_document(library: Lib, paper_id: str) -> DocModel:
    await _paper(library, paper_id)
    doc = await library.store.document(paper_id)
    if doc is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "The paper is not parsed yet")
    return doc


@router.get("/papers/{paper_id}/terms")
async def get_terms(library: Lib, paper_id: str) -> Glossary | None:
    """Null until the terms have been looked for."""
    await _paper(library, paper_id)
    return await library.store.glossary(paper_id)


@router.post("/papers/{paper_id}/terms")
async def find_terms(library: Lib, paper_id: str) -> Glossary:
    paper = await _paper(library, paper_id)
    if not paper.has_document:
        raise HTTPException(status.HTTP_409_CONFLICT, "The paper is not read yet. Try again in a moment.")
    try:
        return await library.find_terms(paper_id)
    except LLMError as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, f"The model could not find the terms: {exc}") from exc


@router.get("/papers/{paper_id}/graph")
async def get_graph(library: Lib, paper_id: str, version: int | None = None) -> dict[str, Any]:
    await _paper(library, paper_id)
    graph = await library.store.graph(paper_id, version)
    if graph is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "The map is not built yet")
    return graph


@router.get("/papers/{paper_id}/events", response_class=EventSourceResponse)
async def paper_events(library: Lib, paper: Existing) -> AsyncIterator[JobEvent]:
    """Progress of the paper's running job; ends with a done or failed event, or at once when idle."""
    if paper.job_id is None:
        state = "failed" if paper.status == "failed" else "done"
        yield JobEvent(stage=paper.status, percent=100, message=paper.error or "", status=state)
        return
    async for event in library.jobs.events(paper.job_id):
        yield JobEvent(stage=event.stage, percent=event.percent, message=event.message)
    final = await _paper(library, paper.id)
    failed = final.status == "failed"
    yield JobEvent(stage=final.status, percent=100, message=final.error or "", status="failed" if failed else "done")


@router.get("/papers/{paper_id}/annotations")
async def list_annotations(library: Lib, paper_id: str) -> list[Annotation]:
    await _paper(library, paper_id)
    return await library.store.annotations(paper_id)


@router.post("/papers/{paper_id}/annotations", status_code=status.HTTP_201_CREATED)
async def add_annotation(library: Lib, paper_id: str, body: AnnotationIn) -> Annotation:
    await _paper(library, paper_id)
    return await library.store.add_annotation(paper_id, body)


@router.patch("/papers/{paper_id}/annotations/{ann_id}")
async def patch_annotation(library: Lib, paper_id: str, ann_id: str, body: AnnotationPatch) -> Annotation:
    ann = await library.store.patch_annotation(paper_id, ann_id, body)
    if ann is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such annotation")
    return ann


@router.delete("/papers/{paper_id}/annotations/{ann_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_annotation(library: Lib, paper_id: str, ann_id: str) -> None:
    if not await library.store.delete_annotation(paper_id, ann_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such annotation")


@router.get("/papers/{paper_id}/views/{view}")
async def get_view_state(library: Lib, paper_id: str, view: str) -> dict[str, Any]:
    await _paper(library, paper_id)
    return await library.store.view_state(paper_id, view) or {}


@router.put("/papers/{paper_id}/views/{view}", status_code=status.HTTP_204_NO_CONTENT)
async def put_view_state(library: Lib, paper_id: str, view: str, body: dict[str, Any]) -> None:
    await _paper(library, paper_id)
    await library.store.put_view_state(paper_id, view, body)
