"""Folders for the library's papers; Zotero imports arrive in folders named after their collections."""

from fastapi import APIRouter, HTTPException, status

from papergraph import FolderIn, FolderRename
from paprish_api.deps import Db
from paprish_api.folders.paths import clean, within

router = APIRouter(tags=["folders"])


@router.get("/folders")
async def get_folders(db: Db) -> list[str]:
    return await db.folders.paths()


@router.post("/folders", status_code=status.HTTP_201_CREATED)
async def add_folder(db: Db, body: FolderIn) -> list[str]:
    await db.folders.add(clean(body.path))
    return await db.folders.paths()


@router.patch("/folders")
async def rename_folder(db: Db, body: FolderRename) -> list[str]:
    path, to = clean(body.path), clean(body.to)
    if path not in await db.folders.paths():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such folder.")
    if within(to, path) and to != path:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "A folder can't be moved inside itself.")
    await db.folders.rename(path, to)
    return await db.folders.paths()


@router.delete("/folders")
async def delete_folder(db: Db, path: str) -> list[str]:
    """Deletes the folder and its subfolders; their papers stay in the library."""
    await db.folders.delete(clean(path))
    return await db.folders.paths()
