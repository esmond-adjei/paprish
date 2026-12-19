"""Building a paper's map, its earlier versions, and the state each view keeps."""

from typing import Any

from fastapi import APIRouter, HTTPException, Response, status

from papergraph import BuildRequest, Lens, LensKind, MapEdit, MapEditIn, MapVersion, PaperCreated, PaperRecord
from paprish_api.deps import Db, Existing, Lib, paper_or_404
from paprish_llm import LLMError

router = APIRouter(tags=["maps"])


@router.post("/papers/build")
async def build_maps(library: Lib, body: BuildRequest) -> list[PaperRecord]:
    """Queues map builds for several papers; they run one after another."""
    return await library.build_maps(body.ids)


@router.post("/papers/{paper_id}/extract")
async def build_map(library: Lib, paper: Existing) -> PaperCreated:
    """Builds the paper's map with the model; an existing map is kept as an earlier version."""
    if paper.source == "sample":
        raise HTTPException(status.HTTP_409_CONFLICT, "The sample paper keeps its hand-built map")
    job_id = library.start(paper.id, build_map=True)
    return PaperCreated(paper=await paper_or_404(library, paper.id), job_id=job_id)


@router.get("/papers/{paper_id}/versions")
async def list_versions(db: Db, paper: Existing) -> list[MapVersion]:
    return await db.maps.versions(paper.id)


@router.get("/papers/{paper_id}/graph", response_model=dict[str, Any])
async def get_graph(db: Db, paper: Existing, version: int | None = None) -> Response:
    graph = await db.maps.get_json(paper.id, version)
    if graph is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This map hasn't been built yet")
    return Response(graph, media_type="application/json")


@router.get("/papers/{paper_id}/views/{view}")
async def get_view_state(db: Db, paper: Existing, view: str) -> dict[str, Any]:
    return await db.maps.view_state(paper.id, view) or {}


@router.put("/papers/{paper_id}/views/{view}", status_code=status.HTTP_204_NO_CONTENT)
async def put_view_state(db: Db, paper: Existing, view: str, body: dict[str, Any]) -> None:
    await db.maps.put_view_state(paper.id, view, body)


@router.get("/papers/{paper_id}/edits")
async def list_edits(db: Db, paper: Existing) -> list[MapEdit]:
    return await db.edits.for_paper(paper.id)


@router.put("/papers/{paper_id}/edits/{node_id}")
async def put_edit(db: Db, paper: Existing, node_id: str, body: MapEditIn) -> MapEdit:
    return await db.edits.put(paper.id, node_id, body)


@router.delete("/papers/{paper_id}/edits/{node_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_edit(db: Db, paper: Existing, node_id: str) -> None:
    """Puts the topic back as the map built it."""
    if not await db.edits.delete(paper.id, node_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such edit")


@router.get("/papers/{paper_id}/lens/{kind}")
async def get_lens(db: Db, paper: Existing, kind: LensKind, version: int) -> Lens | None:
    """Null until the map version has been reworded."""
    return await db.lenses.get(paper.id, version, kind)


@router.post("/papers/{paper_id}/lens/{kind}")
async def make_lens(library: Lib, paper: Existing, kind: LensKind, version: int) -> Lens:
    try:
        return await library.make_lens(paper.id, version, kind)
    except KeyError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such map version") from exc
    except LLMError as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(exc)) from exc
