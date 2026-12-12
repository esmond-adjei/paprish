"""Building a paper's map, its earlier versions, and the state each view keeps."""

from typing import Any

from fastapi import APIRouter, HTTPException, status

from papergraph import BuildRequest, MapVersion, PaperCreated, PaperRecord
from paprish_api.deps import Db, Existing, Lib, paper_or_404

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


@router.get("/papers/{paper_id}/graph")
async def get_graph(db: Db, paper: Existing, version: int | None = None) -> dict[str, Any]:
    graph = await db.maps.get(paper.id, version)
    if graph is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "The map is not built yet")
    return graph


@router.get("/papers/{paper_id}/views/{view}")
async def get_view_state(db: Db, paper: Existing, view: str) -> dict[str, Any]:
    return await db.maps.view_state(paper.id, view) or {}


@router.put("/papers/{paper_id}/views/{view}", status_code=status.HTTP_204_NO_CONTENT)
async def put_view_state(db: Db, paper: Existing, view: str, body: dict[str, Any]) -> None:
    await db.maps.put_view_state(paper.id, view, body)
