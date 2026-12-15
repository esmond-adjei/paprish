"""Importing from the user's Zotero library, on this computer or on zotero.org."""

import asyncio

from fastapi import APIRouter, HTTPException, status

from papergraph import ZoteroFolder, ZoteroImport, ZoteroImportResult, ZoteroStatus, ZoteroWebKey
from paprish_api.deps import Lib
from paprish_api.papers.library import Library
from paprish_api.zotero.importer import (
    FOLDER_SETTING,
    WEB_SETTING,
    Source,
    as_folder,
    default_folder,
    folder,
    import_items,
    local_source,
    save_web_key,
    web_account,
    web_source,
    zotero_status,
)
from paprish_pipeline.sources.zotero import ZoteroError

router = APIRouter(tags=["zotero"])


async def _local(library: Library) -> ZoteroStatus:
    path = await folder(library)
    return await zotero_status(library, local_source(path), path=str(path))


async def _web(library: Library) -> ZoteroStatus:
    saved = await web_account(library)
    if saved is None:
        return ZoteroStatus(found=False, path="", default_path=str(default_folder()))
    key, account = saved
    return await zotero_status(
        library, web_source(key, account), account=account.username or str(account.user_id), files=account.files
    )


@router.get("/zotero")
async def get_zotero(library: Lib) -> ZoteroStatus:
    return await _local(library)


@router.put("/zotero/folder")
async def put_zotero_folder(library: Lib, body: ZoteroFolder) -> ZoteroStatus:
    try:
        path = await asyncio.to_thread(as_folder, body.path)
    except ZoteroError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    await library.stores.settings.put(FOLDER_SETTING, str(path))
    return await _local(library)


@router.delete("/zotero/folder")
async def reset_zotero_folder(library: Lib) -> ZoteroStatus:
    """Goes back to the configured default folder."""
    await library.stores.settings.delete(FOLDER_SETTING)
    return await _local(library)


@router.get("/zotero/web")
async def get_zotero_web(library: Lib) -> ZoteroStatus:
    """The library on zotero.org that the saved key opens; the key itself is never sent back."""
    return await _web(library)


@router.put("/zotero/web")
async def put_zotero_web(library: Lib, body: ZoteroWebKey) -> ZoteroStatus:
    try:
        await save_web_key(library, body.key)
    except ZoteroError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    return await _web(library)


@router.delete("/zotero/web", status_code=status.HTTP_204_NO_CONTENT)
async def forget_zotero_web(library: Lib) -> None:
    await library.stores.settings.delete(WEB_SETTING)


@router.post("/zotero/import")
async def post_zotero_import(library: Lib, body: ZoteroImport) -> ZoteroImportResult:
    source: Source
    if body.source == "web":
        saved = await web_account(library)
        if saved is None:
            raise HTTPException(status.HTTP_409_CONFLICT, "Connect to zotero.org first.")
        source = web_source(*saved)
    else:
        source = local_source(await folder(library))
    try:
        return await import_items(library, source, body)
    except ZoteroError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
