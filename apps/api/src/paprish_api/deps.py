"""Request dependencies shared by every domain's routes."""

from typing import Annotated

from fastapi import Depends, HTTPException, Request, status

from papergraph import PaperRecord
from paprish_api.papers.library import Library
from paprish_api.stores import Stores


def get_library(request: Request) -> Library:
    library: Library | None = getattr(request.app.state, "library", None)
    if library is None:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Your library isn't available right now")
    return library


Lib = Annotated[Library, Depends(get_library)]


def get_stores(library: Lib) -> Stores:
    return library.stores


Db = Annotated[Stores, Depends(get_stores)]


async def paper_or_404(library: Library, paper_id: str) -> PaperRecord:
    paper = await library.get(paper_id)
    if paper is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "That paper isn't in your library")
    return paper


async def _existing(library: Lib, paper_id: str) -> PaperRecord:
    return await paper_or_404(library, paper_id)


# A 404 must be raised before a streaming response starts, so streams take the paper as a dependency.
Existing = Annotated[PaperRecord, Depends(_existing)]
