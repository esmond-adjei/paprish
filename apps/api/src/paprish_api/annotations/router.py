"""The reader's own highlights and notes on a paper."""

from fastapi import APIRouter, HTTPException, status

from papergraph import Annotation, AnnotationIn, AnnotationPatch
from paprish_api.deps import Db, Existing

router = APIRouter(tags=["annotations"])


@router.get("/annotations")
async def all_annotations(db: Db) -> list[Annotation]:
    return await db.annotations.all()


@router.get("/papers/{paper_id}/annotations")
async def list_annotations(db: Db, paper: Existing) -> list[Annotation]:
    return await db.annotations.for_paper(paper.id)


@router.post("/papers/{paper_id}/annotations", status_code=status.HTTP_201_CREATED)
async def add_annotation(db: Db, paper: Existing, body: AnnotationIn) -> Annotation:
    return await db.annotations.add(paper.id, body)


@router.patch("/papers/{paper_id}/annotations/{ann_id}")
async def patch_annotation(db: Db, paper_id: str, ann_id: str, body: AnnotationPatch) -> Annotation:
    ann = await db.annotations.patch(paper_id, ann_id, body)
    if ann is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such annotation")
    return ann


@router.delete("/papers/{paper_id}/annotations/{ann_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_annotation(db: Db, paper_id: str, ann_id: str) -> None:
    if not await db.annotations.delete(paper_id, ann_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such annotation")
