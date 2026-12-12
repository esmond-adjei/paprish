"""Importing from the user's Zotero library, and choosing which library to import from."""

import asyncio

from fastapi import APIRouter, HTTPException, status

from papergraph import ZoteroFolder, ZoteroImport, ZoteroImportResult, ZoteroStatus
from paprish_api.deps import Lib
from paprish_api.zotero.importer import FOLDER_SETTING, as_folder, default_folder, folder, import_items, zotero_status
from paprish_pipeline.sources.zotero import ZoteroError

router = APIRouter(tags=["zotero"])


@router.get("/zotero")
async def get_zotero(library: Lib) -> ZoteroStatus:
    return await zotero_status(library, await folder(library))


@router.put("/zotero/folder")
async def put_zotero_folder(library: Lib, body: ZoteroFolder) -> ZoteroStatus:
    try:
        path = await asyncio.to_thread(as_folder, body.path)
    except ZoteroError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    await library.stores.settings.put(FOLDER_SETTING, str(path))
    return await zotero_status(library, path)


@router.delete("/zotero/folder")
async def reset_zotero_folder(library: Lib) -> ZoteroStatus:
    """Goes back to the configured default folder."""
    await library.stores.settings.delete(FOLDER_SETTING)
    return await zotero_status(library, default_folder())


@router.post("/zotero/import")
async def post_zotero_import(library: Lib, body: ZoteroImport) -> ZoteroImportResult:
    try:
        return await import_items(library, await folder(library), body)
    except ZoteroError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
