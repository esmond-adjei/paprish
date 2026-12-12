"""Folders for the library's papers; Zotero imports arrive in folders named after their collections."""

from fastapi import APIRouter, HTTPException, status

from papergraph import FolderIn, FolderRename
from paprish_api.folder_paths import clean, within
from paprish_api.routes import Lib

router = APIRouter(tags=["folders"])


@router.get("/folders")
async def get_folders(library: Lib) -> list[str]:
    return await library.store.folders()


@router.post("/folders", status_code=status.HTTP_201_CREATED)
async def add_folder(library: Lib, body: FolderIn) -> list[str]:
    await library.store.add_folder(clean(body.path))
    return await library.store.folders()


@router.patch("/folders")
async def rename_folder(library: Lib, body: FolderRename) -> list[str]:
    path, to = clean(body.path), clean(body.to)
    if path not in await library.store.folders():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such folder.")
    if within(to, path) and to != path:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "A folder cannot move inside itself.")
    await library.store.rename_folder(path, to)
    return await library.store.folders()


@router.delete("/folders")
async def delete_folder(library: Lib, path: str) -> list[str]:
    """Deletes the folder and its subfolders; their papers stay in the library."""
    await library.store.delete_folder(clean(path))
    return await library.store.folders()
